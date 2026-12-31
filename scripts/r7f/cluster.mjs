// Run only against a freshly initialised loopback cluster owned by this process.
// No remote URL, existing data directory or production credentials are accepted.
import {execFileSync, spawn} from "node:child_process";
import {createInterface} from "node:readline";
import {join, resolve} from "node:path";
import {mkdirSync, mkdtempSync, writeFileSync, unlinkSync, readFileSync, readdirSync, rmSync, existsSync} from "node:fs";
import {randomUUID,randomInt} from "node:crypto";

export async function isolated(test) {
  const temp=resolve("artifacts");
  mkdirSync(temp,{recursive:true});
  const root=mkdtempSync(join(temp,"trivia-r7f-"));
  const data=join(root,"cluster"), log=join(root,"pg.log"), pass=join(root,"password");
  const win=process.platform==="win32";
  const bin=process.env.PG_BIN||"";
  const program=name=>join(bin,name+(win?".exe":""));
  const port=String(randomInt(52000,59999));
  const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^PG/i.test(k)));
  Object.assign(env,{PGPASSWORD:randomUUID(), PGCLIENTENCODING:"UTF8", LC_ALL:"C",PGCONNECT_TIMEOUT:"5"});
  const opts={env,windowsHide:true,encoding:"utf8"};
  const run=(name,args,extra={})=>execFileSync(program(name),args,{...opts,timeout:90000,
    stdio:["pipe","pipe","pipe"],maxBuffer:24*1024*1024,...extra});
  const args=["-XqAtw","-h","127.0.0.1","-p",port,"-U","postgres","-d","postgres","-v","ON_ERROR_STOP=1"];
  const workers=new Set();
  let started=false;
  try {
    console.log("Initialising disposable PostgreSQL");
    writeFileSync(pass,env.PGPASSWORD,{mode:0o600});
    try { run("initdb",["-D",data,"-U","postgres","--no-locale","-E","UTF8","--auth=scram-sha-256","--pwfile="+pass]); }
    finally { unlinkSync(pass); }
    console.log("Starting loopback fixture");
    run("pg_ctl",["-D",data,"-l",log,"-o","-h 127.0.0.1 -p "+port+
      " -c wal_level=logical -c max_connections=32 -c shared_buffers=64MB -c log_lock_waits=on -c deadlock_timeout=5ms -c jit=off","-w","start"],{stdio:"ignore"});
    started=true;
    const sql=input=>run("psql",args,{input});
    if (resolve(sql("show data_directory;").trim())!==resolve(data)) throw Error("Unexpected database");
    const migrations=readdirSync("supabase/migrations").filter(f=>f.endsWith(".sql")&&!f.startsWith("20261128202202")).sort();
    const setup=["scripts/test-supabase-bootstrap.sql",...migrations.map(f=>"supabase/migrations/"+f),
      "supabase/seed.sql","scripts/r7a/fixtures.sql"];
    console.log("Loading fixtures");
    sql(setup.map(f=>readFileSync(f,"utf8")).join("\n")+`
      create function r7_test.expire(inst text) returns integer language sql as $$
        update trivia_private.party_rooms set expires_at=clock_timestamp()-interval '1 second'
        where instance_id=inst returning 1
      $$;
      select trivia_private.set_earnings_enabled(true);
    `);
    const version=sql("show server_version;").trim();
    // Keep one psql pipe open per simulated seat. Connection setup is outside
    // timed samples. Each request returns the complete Party response.
    const session=()=>{
      const child=spawn(program("psql"),args,opts);
      workers.add(child);
      const lines=createInterface({input:child.stdout});
      let active, detail="", closed=false;
      child.stderr.on("data",d=>{detail=(detail+d).slice(-1100);});
      const fail=err=>{
        closed=true;
        if (active) { clearTimeout(active.timer);active.reject(err);active=null; }
      };
      child.on("error",fail);
      child.stdin.on("error",fail);
      child.on("close",code=>{workers.delete(child);fail(Error("psql "+code+" "+detail));});
      lines.on("line",line=>{
        if (!active) return fail(Error("Unexpected database output"));
        clearTimeout(active.timer);
        try {active.resolve(JSON.parse(line));} catch(e){active.reject(e);}
        active=null;
      });
      return query=>new Promise((resolve,reject)=>{
        if (closed||active) return reject(Error("Closed or busy session "+detail));
        const timer=setTimeout(()=>{fail(Error("Local query timed out "+detail));child.kill();},20000);
        active={resolve,reject,timer};
        child.stdin.write("select "+query+";\n");
      });
    };
    await test({session,version,log:()=>readFileSync(log,"utf8")});
  } finally {
    for(const child of workers) child.stdin.end();
    // Never remove another database. A failed stop leaves the temp cluster intact.
    if (started || existsSync(join(data,"postmaster.pid"))) run("pg_ctl",["-D",data,"-m","fast","-w","stop"],{stdio:"ignore"});
    if (!existsSync(join(data,"postmaster.pid")) && resolve(root).startsWith(join(temp,"trivia-r7f-"))) rmSync(root,{recursive:true,force:true,maxRetries:5});
  }
}

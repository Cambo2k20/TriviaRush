import assert from "node:assert/strict";

Deno.test("web exchange, explicit confirmation, identity ownership and single-use proofs", async () => {
  const original = globalThis.fetch;
  const env = {SUPABASE_URL:"https://local.test",SUPABASE_SERVICE_ROLE_KEY:"mock-admin",
    DISCORD_CLIENT_ID:"game",DISCORD_CLIENT_SECRET:"test-only"};
  const previous = Object.keys(env).map(k=>[k,Deno.env.get(k)] as const);
  const guest = {id:crypto.randomUUID(),is_anonymous:true};
  const account = {id:crypto.randomUUID(),email:"private@example.com",is_anonymous:false,email_confirmed_at:new Date().toISOString()};
  const other = {...account,id:crypto.randomUUID()};
  const fresh = (id:string, method="password",age=0)=>"a."+btoa(JSON.stringify({
    sub:id,amr:[{method,timestamp:Date.now()/1000-age}]}))+".z";
  const active = fresh(account.id);
  const wrong = fresh(other.id);
  const tickets = new Set<string>();
  let discord = "284", owner = "", linkAttempts = 0, tokens = 0, creates = 0, reassign = false;
  let pending = false, privateError = false, timedOut = false;
  const ok = (body:unknown)=>Response.json(body);
  const empty = ()=>new Response(null,{status:204});
  const bad = ()=>Response.json({message:"bad"},{status:400});
  const web="https://playtriviarush.com";
  const exchange={code:"authorized-once",verifier:"v".repeat(43),action:"exchange"};
  const calls:string[]=[];
  try {
    for(const [k,v] of Object.entries(env))Deno.env.set(k,v);
    globalThis.fetch=async(input,init)=>{
      const req=new Request(input,init);
      const url=new URL(req.url);
      const token=req.headers.get("Authorization")?.slice(7);
      calls.push(url.pathname);
      switch(url.pathname){
        case "/auth/v1/user":
          if(token==="invalid")return bad();
          return ok(token==="guest"?guest:token===wrong?other:account);
        case "/rest/v1/rpc/get_player_privacy":
          assert.notEqual(token,"mock-admin");
          if(privateError)return bad();
          return ok({linked:false,request:pending?"delete":null});
        case "/api/oauth2/token":{
          const body=new URLSearchParams(await req.text());
          assert.equal(body.get("redirect_uri"),web+"/discord-return.html");
          assert.equal(body.get("client_secret"),"test-only");
          assert.equal(body.get("code_verifier"),exchange.verifier);
          if (body.get("code")==="cancelled")return bad();
          return ok({access_token:"discord-api-only",scope:"identify"});
        }
        case "/api/v10/users/@me":
          assert.equal(token,"discord-api-only");
          return ok({id:discord,username:"tester",global_name:"Test player"});
        case "/rest/v1/discord_web_confirmations":{
          assert.equal(token,"mock-admin");
          if (req.method==="POST"){
            const row=await req.json();
            assert.deepEqual(Object.keys(row),["digest"]);
            assert.match(row.digest,/^[a-f0-9]{64}$/);
            tickets.add(row.digest);return empty();
          }
          const digest=url.searchParams.get("digest")?.slice(3);
          if(!digest)return empty();
          assert.ok(url.searchParams.get("expires_at")?.startsWith("gt."));
          return ok(tickets.delete(digest)&&!timedOut?[{digest}]:[]);
        }
        case "/rest/v1/discord_links":{
          assert.equal(token,"mock-admin");
          if(req.method==="GET")return ok(owner?[{user_id:owner,discord_handle:"tester",discord_username:"Test player"}]:[]);
          const link=await req.json();
          assert.equal(req.method,"POST");
          assert.equal(link.discord_user_id,discord);
          linkAttempts++;
          if(reassign)return Response.json({code:"23505",message:"conflict"},{status:409});
          owner=link.user_id;
          return empty();
        }
        case "/auth/v1/admin/users/"+account.id:
          return ok(account);
        case "/auth/v1/admin/users":{
          creates++;
          const body=await req.json();
          assert.equal(body.email,"discord-"+discord+"@triviarush.internal");
          assert.ok(body.app_metadata.trivia_signup);
          return ok({id:other.id,email:body.email});
        }
        case "/rest/v1/profiles":
          assert.equal((await req.json()).id,other.id);
          return empty();
        case "/auth/v1/admin/generate_link":{
          tokens++;
          return ok({id:owner,email:(await req.json()).email,hashed_token:"verified-player"});
        }
        default:throw Error("Unexpected fetch "+url.pathname);
      }
    };
    const handler=(await import("../supabase/functions/discord-web-auth/index.ts")).default;
    const send=async(body:object,token="guest",origin=web)=>{
      const result=await handler.fetch(new Request("https://local.test/functions/v1/discord-web-auth",{
        method:"POST",headers:{Origin:origin,"Content-Type":"application/json",Authorization:"Bearer "+token},
        body:JSON.stringify(body)
      }));
      if(origin!==web)return {status:result.status} as Record<string,unknown>;
      assert.equal(result.headers.get("Cache-Control"),"no-store");
      const data=await result.json();
      assert.doesNotMatch(JSON.stringify(data),/test-only|@example|discord-api-only|mock-admin/);
      return {...data,status:result.status};
    };
    const login={...exchange,intent:"login",player:guest.id};
    const link={...exchange,intent:"link",player:account.id};
    assert.equal((await send(login,"guest","https://wrong.example")).status,403);
    assert.equal((await send(login,"invalid")).status,401);
    assert.equal((await send(link,"guest")).status,401);
    assert.equal((await send({...link,player:guest.id})).error,"email");
    assert.equal((await send({...login,player:account.id},active)).status,409);
    assert.equal((await send({...login,verifier:"short"})).status,400);
    assert.ok(!calls.includes("/api/oauth2/token"));
    assert.equal((await send({...login,code:"cancelled"})).error,"discord");
    pending=true;
    assert.equal((await send(link,active)).error,"account");
    pending=false;privateError=true;
    assert.equal((await send(link,active)).error,"unavailable");
    privateError=false;
    const review=await send(link,active);
    assert.equal(review.confirmation,"link");
    assert.equal(linkAttempts,0);
    const confirm={action:"confirm",intent:"link",player:account.id,identity:review.identity,ticket:review.ticket};
    assert.equal((await send(confirm,fresh(account.id,"magiclink"))).error,"reauth");
    assert.equal((await send(confirm,fresh(account.id,"password",600))).error,"reauth");
    assert.equal((await send({...confirm,player:other.id},wrong)).error,"expired");
    assert.equal((await send({...confirm,identity:{...review.identity,id:"338"}},active)).error,"expired");
    assert.equal((await send({...confirm,intent:"login",player:guest.id})).error,"expired");
    assert.equal(linkAttempts,0);
    assert.equal((await send(confirm,active)).linked,true);
    assert.equal(owner,account.id);
    assert.equal((await send(confirm,active)).error,"expired");
    assert.equal((await send(link,active)).error,"conflict");
    assert.equal((await send(login)).token_hash,"verified-player");
    assert.equal(tokens,1);assert.equal(creates,0);assert.equal(linkAttempts,1);
    owner="";discord="932";
    const next=await send(link,active);
    reassign=true;
    assert.equal((await send({...confirm,ticket:next.ticket,identity:next.identity},active)).error,"conflict");
    assert.equal(owner,"");reassign=false;
    const first=await send(login);
    assert.equal(first.confirmation,"create");
    assert.equal(creates,0);
    timedOut=true;
    const create={action:"confirm",intent:"login",player:guest.id,ticket:first.ticket,identity:first.identity};
    assert.equal((await send(create)).error,"expired");
    timedOut=false;
    const again=await send(login);
    assert.equal((await send({...create,ticket:again.ticket})).token_hash,"verified-player");
    assert.equal(creates,1);assert.equal(tokens,2);assert.equal(owner,other.id);
  } finally {
    globalThis.fetch=original;
    for(const [k,v] of previous) if(v===undefined)Deno.env.delete(k);else Deno.env.set(k,v);
  }
});

import assert from "node:assert/strict";
import {chromium} from "playwright-core";
import {readFileSync} from "node:fs";

const browser=await chromium.launch({
  ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{channel:"chrome"}),
  headless:true,args:["--mute-audio","--disable-gpu","--disable-background-networking"]
});
try{
  const page=await browser.newPage({hasTouch:true,reducedMotion:"reduce"});
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.setDefaultTimeout(4500);
  await page.route("**/*",route=>{
    const u=new URL(route.request().url());
    if(u.origin!=="https://example.test")return route.abort();
    if(u.pathname==="/")return route.fulfill({contentType:"text/html",body:readFileSync("index.html","utf8")
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,"")});
    if(!/\.(css|woff2|js)$/.test(u.pathname))return route.abort();
    return route.fulfill({path:"."+u.pathname});
  });
  await page.goto("https://example.test/");
  await page.addScriptTag({url:"/estimate.js"});
  await page.evaluate(()=>{
    const $=id=>document.getElementById(id);
    $("numeric").showModal();
    document.querySelector(".gt-nav [data-voice-host]").hidden=false;
    document.querySelector(".gt-nav .mute").textContent="FX on";
    window.actions=[];
    window.stage=EstimateStage.create({root:$("show"),dialog:$("inspect"),announce:$("announce"),
      send:async a=>actions.push(a),practice:()=>$("show").dataset.daily==="practice"});
    window.frame={
      step:"step",number:1,me:1,host:1,players:[1,2].map(seat=>({seat,name:"Friend "+seat,online:true,playing:true})),
      phase:"estimate_question",server_now:new Date().toISOString(),deadline:new Date(Date.now()+20000).toISOString(),
      estimation:{run_id:"run",round_token:"q1",can_lock:true,mine:null,
        question:{category_id:"science",unit:"celsius",prompt:"At what temperature does water boil at standard atmospheric pressure?",
          min:"-100",max:"200",step:"1",precision:0,start_tick:150,scale:"linear"},
        standings:[1,2].map(seat=>({seat,rank:seat,score:0}))}
    };
  });
  async function checkFit(label,bottom){
    const boxes=await page.evaluate(()=>{
      const selectors=["#gt-time","#gt-field","#gt-input","#gt-lock","#out",".gt-nav .mute"];
      if(document.querySelector("#show[data-daily]")){
        selectors.push(".gt-nav .mix-open");
        if(document.querySelector(".gt-nav [data-voice-host]").offsetWidth)selectors.push(".gt-nav [data-voice-host]");
      }
      if(!["short","tiny"].includes(document.querySelector("#numeric").dataset.fit))selectors.push("#gt-range");
      return selectors.map(s=>{
        const el=document.querySelector(s),b=el.getBoundingClientRect();
        const top=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2);
        return {s,x:b.x,y:b.y,right:b.right,bottom:b.bottom,height:b.height,
          hit:el.contains(top)||top?.contains(el)||false};
      });
    });
    for(const b of boxes){
      assert.ok(b.y>=0&&b.x>=0&&b.right<=page.viewportSize().width+.1&&b.bottom<=bottom+.1&&b.hit&&
        (b.s==="#gt-time"||b.height>=44),label+" "+JSON.stringify(b));
    }
  }
  for(const [width,height,size,daily] of [[640,320,16],[844,390,16],[568,320,16,"practice"],[640,320,20],
      [844,390,20,"true"],[480,300,16],[390,844,16],[320,568,16],
      [390,844,16,"true"],[320,568,16,"practice"],[680,375,16,"true"]]){
    const label=width+"x"+height+" font "+size;
    await page.setViewportSize({width,height});
    await page.evaluate(({size,width,daily})=>{
      stage.clear();
      document.documentElement.style.fontSize=size+"px";
      document.querySelector("#numeric").scrollTop=0;
      const show=document.querySelector("#show");
      if(daily)show.dataset.daily=daily;
      else delete show.dataset.daily;
      stage.render(frame);
      if(width===568&&document.querySelector("#gt-time").textContent!=="Practice")throw Error("Practice timer");
    },{size,width,daily});
    await page.evaluate(()=>document.fonts.ready);
    await checkFit(label,height);
    assert.equal(await page.locator(".gt-review").count(),0);
    await page.locator("#gt-input").fill("37");
    const h=width>height?(size===20?204:132):355;
    await page.evaluate(h=>{
      Object.defineProperty(visualViewport,"height",{value:h,configurable:true});
      visualViewport.dispatchEvent(new Event("resize"));
    },h);
    await checkFit(label+" typing",h);
    await page.evaluate(()=>{stage.render(frame);stage.clock();});
    await checkFit(label+" after poll",h);
    await page.locator("#gt-lock").tap();
    assert.deepEqual(await page.evaluate(()=>actions.pop()),{p_action:"v2:estimate",p_step:"step",p_pick:137});
    await page.evaluate(()=>{delete visualViewport.height;visualViewport.dispatchEvent(new Event("resize"));});
    console.log("PASS clock, editable input, slider and lock",label);
  }
  // Keep the complete number, noun and score row visible at normal zoom.
  for(const [width,height,size,amount,unit] of [[1915,918,24,9890,"steps"],[1366,768,20,12000,"steps"],
      [390,844,16,65000,"insects"],[320,568,16,1234567,"square kilometres"]]){
    await page.setViewportSize({width,height});
    await page.evaluate(({size,amount,unit})=>{
      stage.clear();
      document.documentElement.style.fontSize=size+"px";
      document.querySelector("#numeric").scrollTop=0;
      document.querySelector("#show").dataset.daily="practice";
      const question={...frame.estimation.question,category_id:"sport",min:"0",max:String(Math.max(12000,amount)),
        unit:"count",count_label:{one:"item",other:unit},start_tick:amount,
        prompt:"A cyclist climbed the same skyscraper four times in a single day in the city. How many steps did he ride up in total?"};
      stage.render({...frame,players:frame.players.slice(0,1),solo:true,practice:true,estimation:{...frame.estimation,question}});
    },{size,amount,unit});
    await page.evaluate(()=>document.fonts.ready);
    const input=page.locator("#gt-input");
    assert.equal(await input.inputValue(),amount.toLocaleString("en-GB"));
    for(const typed of [false,true]){
      if(typed)await input.fill(String(amount));
      const fit=await page.evaluate(()=>{
        const el=id=>document.getElementById(id);
        const field=el("gt-field"),input=el("gt-input"),suffix=field.querySelector("span");
        const box=field.getBoundingClientRect(),a=input.getBoundingClientRect(),b=suffix.getBoundingClientRect();
        return {width:el("show").offsetWidth,score:el("gt-roster").getBoundingClientRect().bottom,
          visible:input.scrollWidth<=input.clientWidth+1&&a.left>=box.left&&a.right<=box.right&&
            b.left>=box.left&&b.right<=box.right&&b.bottom<=box.bottom&&b.top>=box.top,
          unit:suffix.textContent};
      });
      assert.equal(fit.unit,unit);
      assert.ok(fit.visible,JSON.stringify({width,amount,typed,fit}));
      if(width===1915)assert.equal(fit.width,848);
      if(!typed)assert.ok(fit.score<=height,JSON.stringify({width,fit}));
    }
    await input.blur();
    assert.equal(await input.inputValue(),amount.toLocaleString("en-GB"));
  }
  console.log("PASS responsive readouts with formatted numbers, long units and typed values");
  await page.evaluate(()=>{
    stage.clear();
    delete document.querySelector("#show").dataset.daily;
    const review=["48","50","52",null,"50"].map((estimate,i)=>({number:i+1,estimate,points:i===3?0:900,
      answer:"50",unit:"metre",precision:0,prompt:"Question "+(i+1),delta:estimate==null?null:String(estimate-50),
      source:{title:"Source "+(i+1),url:i===1?"javascript:alert(1)":"https://example.test/fact"},
      explanation:"Example <img src=x> explanation."}));
    window.finalFrame={...frame,phase:"estimate_final",step:"end",rematch:{mine:false,total:1,ready:0},
      estimation:{run_id:"run",standings:frame.estimation.standings,winners:[1],awards:[],session:[{seat:1,wins:3}],review}};
    stage.render(finalFrame);
  });
  const again=page.locator("#gt-again");
  assert.ok(await again.isDisabled());
  assert.match(await page.locator(".gt-rematch").innerText(),/at least two/);
  assert.doesNotMatch(await again.innerText(),/1\/1|Play again/);
  assert.equal(await page.locator(".gt-review details").count(),5);
  for(const [i,word] of ["2 m under","Exact!","2 m over","No estimate"].entries()){
    await page.locator("#gt-round-"+(i+1)).click();
    assert.ok((await page.locator(".gt-detail").nth(i).innerText()).includes(word));
  }
  assert.equal(await page.locator(".gt-review img").count(),0);
  assert.equal(await page.locator(".gt-source").count(),4);
  assert.equal(await page.locator(".gt-source").first().getAttribute("href"),"https://example.test/fact");
  await page.locator("#gt-round-3").focus();
  const reading=await page.locator("#numeric").evaluate(el=>el.scrollTop);
  await page.evaluate(()=>stage.render({...finalFrame,rematch:{total:2,ready:1,mine:false}}));
  assert.equal(await page.evaluate(()=>document.activeElement.id),"gt-round-3");
  assert.equal(await page.locator("#numeric").evaluate(el=>el.scrollTop),reading);
  assert.equal(await page.locator(".gt-review details[open]").count(),4);
  assert.match(await again.innerText(),/Play again.*1\/2/);
  await again.click();
  await page.evaluate(()=>stage.render({...finalFrame,rematch:{total:1,ready:1,mine:true}}));
  assert.match(await again.innerText(),/Cancel rematch/);
  await again.click();
  await page.locator("#gt-back").click();
  assert.deepEqual(await page.evaluate(()=>actions.map(a=>a.p_action)),["v2:again","v2:withdraw","v2:back"]);
  await page.evaluate(()=>stage.render({...finalFrame,solo:true}));
  assert.equal(await again.innerText(),"Play again");
  assert.ok(await again.isEnabled());
  assert.equal(await page.locator(".gt-review details").count(),5);
  await page.evaluate(()=>stage.render({...finalFrame,me:3,players:[...frame.players,{seat:3,name:"Watcher",playing:false}]}));
  assert.equal(await page.locator(".gt-review,#gt-again,#gt-back").count(),0);
  assert.deepEqual(errors,[]);
  console.log("PASS results for multiplayer, solo and spectators, safe links, vote changes, focus, withdrawal and lobby");
}finally{await browser.close();}

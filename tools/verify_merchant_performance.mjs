import assert from "assert";
import { promises as fs } from "fs";

async function main() {
  const path=new URL("../viewer/bridge-counter-delivery.js",import.meta.url);
  const source=await fs.readFile(path,"utf8");
  const math=`const MathUtils={
    clamp:(x,min,max)=>Math.max(min,Math.min(max,x)),
    lerp:(a,b,t)=>a+(b-a)*t,
    smoothstep:(x,min,max)=>{if(x<=min)return 0;if(x>=max)return 1;x=(x-min)/(max-min);return x*x*(3-2*x);}
  };`;
  const instrumented=source.replace('import { MathUtils } from "three";',math);
  assert.notStrictEqual(instrumented,source,"test must load the real controller source");
  const moduleURL="data:text/javascript;base64,"+Buffer.from(instrumented).toString("base64");
  const {createCounterDelivery,createMerchantPerformance}=await import(moduleURL);

  function makeRig() {
    const calls={speak:[],clear:0,attend:[],faces:[],start:0,update:0,position:0,reset:0};
    const merchant={face:{speak(shape,dt){calls.faces.push({shape:shape&&shape.slice(),dt});}}};
    const dialogue={
      current:null,
      speak(id) {calls.speak.push(id);this.current={id,shape:[.8,0,.16],emphasis:.5};},
      speech() {return this.current || {id:null,shape:[0,0,0],emphasis:0};},
      clear() {calls.clear++;this.current=null;},
    };
    const base=createCounterDelivery({x:0,y:.887,z:0},.30);
    const delivery={
      motion:base.motion,pose:base.pose,
      start(method,carried) {calls.start++;base.start(method,carried);},
      update(...args) {calls.update++;return base.update(...args);},
      position(...args) {calls.position++;base.position(...args);},
      reset() {calls.reset++;base.reset();},
      get action() {return base.action;},
    };
    const player={x:1.2,y:.04,z:2.5};
    const carrier={x:0,z:1.22};
    const carried={x:0,y:1.31,z:1.22,yaw:Math.PI};
    const controller=createMerchantPerformance({merchant,dialogue,delivery,
      attend(...args){calls.attend.push(args);},watchDuration:.20,speechDuration:.30});
    const options={line:"delivery",method:"self",player};
    function update(dt=.05,extra={}) {
      const frame={speech:dialogue.speech(),player,carrier,yaw:Math.PI,
        carried,ready:true,merchantReady:true,...extra};
      const outcome=controller.update(dt,frame);
      if(controller.inspect().stage==="delivering" && delivery.action) {
        carrier.x+=delivery.motion.x*dt;
        carrier.z+=delivery.motion.z*dt;
      }
      return outcome;
    }
    return {calls,merchant,dialogue,delivery,player,carrier,carried,controller,options,update};
  }

  function until(rig,predicate,limit=500) {
    for(let i=0;i<limit;i++) {
      const outcome=rig.update(),state=rig.controller.inspect();
      if(predicate(state,outcome)) return {outcome,state};
    }
    assert.fail("stage not reached: "+JSON.stringify(rig.controller.inspect()));
  }

  const rig=makeRig(), {controller,calls,dialogue,delivery}=rig;
  assert.strictEqual(controller.inspect().stage,"idle");
  assert.strictEqual(controller.inspect().progress,0);
  assert.strictEqual(controller.update(.1),null);

  controller.start(rig.options);
  rig.update(.10);
  assert.ok(Math.abs(controller.inspect().age-.10)<1e-9);
  let state=controller.start(rig.options);
  assert.strictEqual(state.stage,"watching");
  assert.strictEqual(state.age,0);
  assert.strictEqual(state.elapsed,0);
  assert.strictEqual(calls.speak.length,0);
  assert.strictEqual(calls.start,0,"repeated start must not stack a delivery");

  until(rig,s=>s.stage==="speaking");
  assert.deepStrictEqual(calls.speak,["delivery"]);
  assert.strictEqual(calls.start,0,"speech must precede the handoff");
  rig.update();
  assert.deepStrictEqual(calls.faces[calls.faces.length-1].shape,[.8,0,.16]);
  const look=calls.attend[calls.attend.length-1];
  assert.strictEqual(look[1],rig.player.x);
  assert.strictEqual(look[2],rig.player.y+1.52);
  assert.strictEqual(look[3],rig.player.z);

  const beforePause=controller.inspect(), speechesBeforePause=calls.speak.length;
  rig.update(2,{interrupted:true});
  const paused=controller.inspect();
  assert.strictEqual(paused.stage,"interrupted");
  assert.strictEqual(paused.resumeStage,"speaking");
  assert.strictEqual(paused.age,beforePause.age);
  assert.strictEqual(paused.elapsed,beforePause.elapsed);
  assert.strictEqual(paused.progress,beforePause.progress);
  assert.strictEqual(dialogue.current,null);
  assert.strictEqual(calls.faces[calls.faces.length-1].shape,null);
  const clearsWhilePaused=calls.clear;
  rig.update(1,{interrupted:true});
  assert.strictEqual(calls.clear,clearsWhilePaused,"repeated interruption must be idempotent");
  rig.update();
  assert.strictEqual(controller.inspect().stage,"speaking");
  assert.ok(Math.abs(controller.inspect().age-beforePause.age-.05)<1e-9);
  assert.strictEqual(calls.speak.length,speechesBeforePause+1,"resume must restore the owned line");

  until(rig,s=>s.deliveryStage!==null);
  assert.strictEqual(calls.start,1);
  until(rig,s=>s.deliveryStage==="raise" && s.deliveryAge>=.10);
  const deliveryPause=controller.inspect();
  const actionAge=delivery.action.age, deliveryUpdates=calls.update;
  const pose={...delivery.pose};
  rig.update(3,{interrupted:true});
  assert.strictEqual(controller.inspect().stage,"interrupted");
  assert.strictEqual(controller.inspect().resumeStage,"delivering");
  assert.strictEqual(controller.inspect().progress,deliveryPause.progress);
  assert.strictEqual(delivery.action.age,actionAge);
  assert.strictEqual(calls.update,deliveryUpdates,"an interrupted handoff must not advance");
  assert.deepStrictEqual({...delivery.pose},pose);
  rig.update();
  assert.strictEqual(controller.inspect().stage,"delivering");
  assert.strictEqual(calls.start,1,"resume must continue rather than restart the handoff");
  assert.ok(Math.abs(delivery.action.age-actionAge-.05)<1e-9);

  const completed=until(rig,s=>s.stage==="done");
  assert.strictEqual(completed.outcome,"done");
  assert.strictEqual(completed.state.result,"done");
  assert.strictEqual(completed.state.progress,1);
  assert.strictEqual(completed.state.deliveryStage,"pass");
  assert.strictEqual(calls.start,1);
  const terminalUpdates=calls.update;
  assert.strictEqual(rig.update(),null,"done must be reported only once");
  assert.strictEqual(calls.update,terminalUpdates);

  const resetCalls=calls.reset;
  state=controller.reset();
  assert.strictEqual(state.stage,"idle");
  assert.strictEqual(state.progress,0);
  assert.strictEqual(state.result,null);
  assert.strictEqual(state.line,null);
  assert.strictEqual(delivery.action,null);
  assert.strictEqual(calls.reset,resetCalls+1);
  controller.reset();
  assert.strictEqual(calls.reset,resetCalls+1,"repeated reset must not cascade into the delivery");
  assert.strictEqual(controller.update(),null);

  controller.start(rig.options);
  until(rig,s=>s.deliveryStage!==null);
  assert.strictEqual(calls.start,2,"a reset performance must be reusable");
  const beforeRestart=calls.reset;
  state=controller.start(rig.options);
  assert.strictEqual(state.stage,"watching");
  assert.strictEqual(state.elapsed,0);
  assert.strictEqual(delivery.action,null);
  assert.strictEqual(calls.reset,beforeRestart+1);
  assert.strictEqual(calls.start,2,"reentry during delivery must reset, not stack");
  const snapshot=controller.inspect();
  snapshot.stage="changed";
  assert.strictEqual(controller.inspect().stage,"watching","inspect must return an independent snapshot");
  controller.reset();

  const blockedRig=makeRig();
  blockedRig.carrier.x=8;
  blockedRig.controller.start(blockedRig.options);
  until(blockedRig,s=>s.deliveryStage!==null);
  const positionsBeforeBlock=blockedRig.calls.position;
  const blocked=blockedRig.update(6);
  assert.strictEqual(blocked,"blocked");
  assert.strictEqual(blockedRig.controller.inspect().stage,"blocked");
  assert.strictEqual(blockedRig.controller.inspect().result,"blocked");
  assert.strictEqual(blockedRig.controller.inspect().deliveryStage,"approach");
  assert.strictEqual(blockedRig.calls.position,positionsBeforeBlock);
  assert.strictEqual(blockedRig.dialogue.current,null,"a blocked performance must release its line");
  blockedRig.controller.start(blockedRig.options);
  assert.strictEqual(blockedRig.controller.inspect().stage,"watching");
  assert.strictEqual(blockedRig.delivery.action,null);

  const foreign=makeRig();
  foreign.controller.start(foreign.options);
  until(foreign,s=>s.stage==="speaking");
  foreign.dialogue.current={id:"pour",shape:[.1,.8,0],emphasis:.2};
  const foreignClears=foreign.calls.clear;
  foreign.controller.reset();
  assert.strictEqual(foreign.calls.clear,foreignClears,"reset must not clear another speaker's line");
  assert.strictEqual(foreign.dialogue.current.id,"pour");

  return {reentrantStarts:3,speechResumes:2,deliveryResumes:1,done:completed.state.stage,
    blocked,reset:controller.inspect().stage,foreignLinePreserved:true,
    finalProgress:completed.state.progress,deliveryCalls:{starts:calls.start,resets:calls.reset}};
}

main().then(report=>console.log(JSON.stringify(report,null,2))).catch(error=>{
  console.error(error);
  process.exitCode=1;
});

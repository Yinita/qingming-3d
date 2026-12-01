import { MathUtils } from "three";

const {clamp,lerp,smoothstep}=MathUtils;
const facing=Math.PI;
const facingError=yaw=>Math.abs(Math.atan2(Math.sin(yaw-facing),Math.cos(yaw-facing)));

// Back the pack up to the runners, then pass its weight to the counter and the receiver.
export function createCounterDelivery(target,back) {
  const station={x:target.x,z:target.z+1.22};
  const unloadZ=target.z+.785;
  const motion={x:0,z:0,yaw:facing};
  const pose={x:0,y:0,z:0,yaw:0,carrierGrip:0,merchantGrip:0,resting:false};
  let action=null;

  function start(method,carried) {
    action={method,stage:"approach",age:0,turn:carried.yaw};
    Object.assign(pose,carried,{carrierGrip:0,merchantGrip:0,resting:false});
  }

  function enter(stage) {
    action.stage=stage;
    action.age=0;
  }

  function drive(actor,x,z,dt,max,away=false) {
    const dx=x-actor.x,dz=z-actor.z,dist=Math.hypot(dx,dz);
    if(dist<=.010) return true;
    const speed=Math.min(max,dist/dt);
    motion.x=dx/dist*speed;
    motion.z=dz/dist*speed;
    if(!away && dist>.055) motion.yaw=Math.atan2(-dx,-dz);
    return false;
  }

  function update(dt,actor,yaw,carried,ready,merchantReady) {
    action.age+=dt;
    motion.x=motion.z=0;
    motion.yaw=facing;
    const {stage,age}=action;
    if(stage==="approach") {
      if(drive(actor,station.x,station.z,dt,1.18)) enter("settle");
      else if(age>5) return "blocked";
    } else if(stage==="settle") {
      if(ready && merchantReady && facingError(yaw)<.035) {
        action.turn=carried.yaw;
        enter("raise");
      } else if(age>5.2) return "blocked";
    } else if(stage==="raise" && age>=.43) {
      enter("back");
    } else if(stage==="back") {
      if(drive(actor,station.x,unloadZ,dt,.65,true)) {
        action.float={x:actor.x,z:actor.z-back};
        enter("pass");
      }
      else if(age>2.3) return "blocked";
    } else if(stage==="pass" && age>=1.19) return "done";
    return null;
  }

  function position(carried) {
    const {stage,age}=action;
    if(stage==="approach" || stage==="settle") {
      Object.assign(pose,carried);
      return;
    }
    pose.yaw=action.turn;
    pose.carrierGrip=stage==="raise" ? smoothstep(age,.02,.31) : 1;
    pose.merchantGrip=0;
    pose.resting=false;
    pose.x=carried.x;
    pose.z=carried.z;
    const clearance=target.y+.034;
    pose.y=stage==="raise" ? lerp(carried.y,clearance,smoothstep(age,.11,.43)) : clearance;
    if(stage==="pass") {
      const slide=smoothstep(age,.34,1.03);
      pose.x=lerp(action.float.x,target.x,slide);
      pose.z=lerp(action.float.z,target.z,slide);
      pose.y=lerp(clearance,target.y,smoothstep(age,.025,.26));
      pose.yaw=lerp(action.turn,Math.round(action.turn/Math.PI)*Math.PI,slide);
      pose.resting=age>=.26;
      pose.carrierGrip=1-smoothstep(age,.36,.61);
      pose.merchantGrip=smoothstep(age,.025,.32)*(1-smoothstep(age,1.03,1.19));
    }
  }

  return {station,unloadZ,motion,pose,start,update,position,
    get action(){return action;},reset(){action=null;}};
}

// Sequence the merchant's attention, line and existing counter handoff without
// owning mission state. The caller moves the carrier using delivery.motion.
export function createMerchantPerformance({merchant,dialogue,delivery,attend,
  watchDuration=.48,speechDuration=1.12}) {
  const deliveryStages=["approach","settle","raise","back","pass"];
  let run=null,stage="idle",resumeStage=null,age=0,elapsed=0,result=null;
  let speechOwned=false,resumeSpeech=false,ownsDelivery=false;

  function clearSpeech() {
    if(!speechOwned) return;
    if(dialogue.speech(0).id===run.line) dialogue.clear();
    speechOwned=false;
  }

  function inspect() {
    const current=stage==="interrupted" ? resumeStage : stage;
    const action=ownsDelivery ? delivery.action : null;
    let progress=0;
    if(current==="watching") progress=.20*(watchDuration>0 ? clamp(age/watchDuration,0,1) : 1);
    else if(current==="speaking") progress=.20+.20*(speechDuration>0 ? clamp(age/speechDuration,0,1) : 1);
    else if(current==="delivering" || current==="blocked") {
      const index=deliveryStages.indexOf(action && action.stage);
      progress=.40+.60*Math.max(0,index)/deliveryStages.length;
    } else if(current==="done") progress=1;
    return {stage,resumeStage:stage==="interrupted" ? resumeStage : null,
      age,elapsed,progress,result,line:run ? run.line : null,method:run ? run.method : null,
      deliveryStage:action ? action.stage : null,deliveryAge:action ? action.age : null};
  }

  function start({line="delivery",method="self",player=null}={}) {
    clearSpeech();
    if(ownsDelivery) delivery.reset();
    ownsDelivery=false;
    run={line,method,player};
    stage="watching";
    resumeStage=null;
    age=elapsed=0;
    result=null;
    resumeSpeech=false;
    return inspect();
  }

  function reset() {
    clearSpeech();
    if(ownsDelivery) delivery.reset();
    ownsDelivery=false;
    run=null;
    stage="idle";
    resumeStage=null;
    age=elapsed=0;
    result=null;
    resumeSpeech=false;
    merchant.face.speak(null,1);
    return inspect();
  }

  function update(dt,frame={}) {
    if(!run) return null;
    dt=Math.max(0,dt);
    const speech=frame.speech || null;
    if(frame.interrupted) {
      if(stage!=="interrupted") {
        resumeStage=stage;
        resumeSpeech=speechOwned;
        clearSpeech();
        stage="interrupted";
      }
      merchant.face.speak(null,dt);
      return null;
    }
    if(stage==="interrupted") {
      stage=resumeStage;
      resumeStage=null;
      if(resumeSpeech) {
        dialogue.speak(run.line);
        speechOwned=true;
      }
      resumeSpeech=false;
    }

    let outcome=null;
    if(dt>0 && (stage==="watching" || stage==="speaking" || stage==="delivering")) {
      age+=dt;
      elapsed+=dt;
      if(stage==="watching" && age>=watchDuration) {
        stage="speaking";
        age=0;
        dialogue.speak(run.line);
        speechOwned=true;
      } else if(stage==="speaking" && age>=speechDuration) {
        stage="delivering";
        age=0;
      } else if(stage==="delivering") {
        if(!ownsDelivery) {
          delivery.start(run.method,frame.carried);
          ownsDelivery=true;
        }
        outcome=delivery.update(dt,frame.carrier,frame.yaw,frame.carried,
          frame.ready===true,frame.merchantReady===true);
        if(outcome) {
          result=outcome;
          stage=outcome;
          age=0;
          if(outcome==="blocked") clearSpeech();
        } else delivery.position(frame.carried);
      }
    }

    const speaking=speechOwned && speech && speech.id===run.line && stage!=="watching" && stage!=="blocked";
    merchant.face.speak(speaking ? speech.shape : null,dt);
    const player=frame.player || run.player;
    const pose=ownsDelivery ? delivery.pose : null;
    if(stage==="delivering" && delivery.action && pose.merchantGrip>.10) {
      attend(merchant,pose.x,pose.y+.27,pose.z,dt,0);
    } else if(player && stage!=="blocked") {
      const sightY=player.sightY!==undefined ? player.sightY : (player.y || 0)+1.52;
      attend(merchant,player.x,sightY,player.z,dt,
        speaking ? .033*(speech.emphasis || 0) : 0);
    }
    return outcome;
  }

  return {start,update,reset,inspect};
}

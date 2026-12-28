// Headless App/hook host: real application functions and JSX; native views,
// Expo capture and React hook scheduling are test adapters, not a native renderer.
const Module = require('node:module');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const React = require('react');
function mountChordApp() {
 const originalLoad=Module._load, originalTsx=Module._extensions['.tsx'], originalTs=Module._extensions['.ts'], dev=global.__DEV__;
 const slots=[], effects=[]; let index=0, dirty=true, tree, onBuffer;
 const same=(a,b)=>a && b && a.length===b.length && a.every((v,i)=>Object.is(v,b[i]));
 const hooks={...React,
  useState(initial) { const i=index++; if(!slots[i]) slots[i]={value:typeof initial==='function'?initial():initial};
   const set=value=>{const next=typeof value==='function'?value(slots[i].value):value;
    if(!Object.is(next,slots[i].value)) {slots[i].value=next;dirty=true;}};
   return [slots[i].value,set]; },
  useRef(initial) {const i=index++; return (slots[i]??={current:initial});},
  useMemo(fn,deps) {const i=index++; if(!slots[i] || !same(slots[i].deps,deps)) slots[i]={value:fn(),deps}; return slots[i].value;},
  useCallback(fn,deps) {return hooks.useMemo(()=>fn,deps);},
  useEffect(fn,deps) {const i=index++; if(!slots[i] || !same(slots[i].deps,deps)) {
   const previous=slots[i]; slots[i]={deps,cleanup:previous?.cleanup};
   effects.push(()=>{previous?.cleanup?.();slots[i].cleanup=fn();}); }},
 };
 const stream={isStreaming:false,start:async()=>{stream.isStreaming=true;},stop:()=>{stream.isStreaming=false;},addListener:()=>({remove(){}})};
 const audio={requestRecordingPermissionsAsync:async()=>({granted:true}),useAudioStream:options=>{onBuffer=options.onBuffer;return {stream};}};
 const native={View:'View',Text:'Text',ScrollView:'ScrollView',Pressable:'Pressable',
  StyleSheet:{create:x=>x},AppState:{currentState:'active',addEventListener:()=>({remove(){}})},Linking:{openSettings:async()=>{}}};
 Module._load=function(request,parent,isMain) {
  if(request==='react') return hooks;
  if(request==='react-native') return native;
  if(request==='expo-audio') return audio;
  if(request==='expo-status-bar') return {StatusBar:'StatusBar'};
  if(request==='react-native-safe-area-context') return {SafeAreaProvider:'SafeAreaProvider',SafeAreaView:'SafeAreaView'};
  if(request.endsWith('/GrandStaff')) return {GrandStaff:props=>React.createElement('GrandStaff',props)};
  if(request.endsWith('/NoteTestingPanel')) return {NoteTestingPanel:()=>null};
  if(request.startsWith('.') && parent?.filename && !path.extname(request)) {
   const target=path.resolve(path.dirname(parent.filename),request+'.ts');
   if(fs.existsSync(target)) return originalLoad.call(this,target,parent,isMain);
  }
  return originalLoad.call(this,request,parent,isMain);
 };
 Module._extensions['.tsx']=(module,filename)=>module._compile(ts.transpileModule(fs.readFileSync(filename,'utf8'),
  {compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}}).outputText,filename);
 Module._extensions['.ts']=Module._extensions['.tsx'];
 global.__DEV__=false;
 const appPath=require.resolve('../../App.tsx'); delete require.cache[appPath];
 delete require.cache[require.resolve('../../src/audio/useLivePitch.ts')];
 const App=require(appPath).default;
 function expand(node) {
  if(node===null || node===undefined || typeof node==='boolean') return null;
  if(Array.isArray(node)) return node.map(expand);
  if(typeof node!=='object') return node;
  if(typeof node.type==='function') return expand(node.type(node.props));
  return {type:node.type,props:node.props,children:expand(node.props?.children)};
 }
 function render() {let count=0; do {dirty=false;index=0;tree=expand(App());while(effects.length) effects.shift()();
  if(++count>20) throw Error('Render loop');} while(dirty);return tree;}
 function all(node=tree) {if(!node || typeof node!=='object') return [];if(Array.isArray(node)) return node.flatMap(n=>all(n));return [node,...all(node.children)];}
 function text(node=tree) {if(node==null) return '';if(Array.isArray(node)) return node.map(text).join('');
  return typeof node==='object'?text(node.children):String(node);}
 render();
 return { render,all,text,stream,
  press(label) {const button=all().find(n=>n.type==='Pressable' && text(n)===label);if(!button) throw Error('Missing button '+label);button.props.onPress();render();},
  async start() {const button=all().find(n=>n.type==='Pressable' && text(n)==='Start Listening');await button.props.onPress();render();},
  async pcm(data) {onBuffer({data,sampleRate:48000,channels:1});await new Promise(r=>setTimeout(r,5));render();},
  cleanup() {for(const slot of slots) slot?.cleanup?.();Module._load=originalLoad;
   Module._extensions['.ts']=originalTs;
   if(originalTsx) Module._extensions['.tsx']=originalTsx;else delete Module._extensions['.tsx'];global.__DEV__=dev;},
 };
}
module.exports={mountChordApp};

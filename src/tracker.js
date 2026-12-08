'use strict';
const path=require('node:path');
const {createDataStore}=require('./data-store');
const {createCatalog}=require('./catalog');
const {createCodes}=require('./codes');
const {createLiveFeed}=require('./gametracker-live');
const liveConfig=require('./live-config');
const {createEnka}=require('./enka');
function createZenlessZoneZero({cacheDir,codesCacheDir,githubToken,fetchImpl,live,liveMaxAgeMs,gameTrackerApiKey,enkaOptions}={}){
 const data=createDataStore({gameId:'zenlesszonezero',cacheDir,githubToken,fetchImpl,bundledDir:path.join(__dirname,'..','data'),github:{owner:'NekoSuneProjectsNPM',repo:'game-tracker',branch:'JsonData',directory:'games/zenlesszonezero'}});
 const catalog=createCatalog(data);
 // Keyless live codes from NekoSune Game Tracker, cached on disk; live:false or NEKOSUNE_GAMETRACKER_LIVE=0 turns them off.
 const liveFeed=createLiveFeed({gameId:liveConfig.gameId,codeGames:liveConfig.live.codeGames,worldGames:liveConfig.live.worldGames,cacheDir:codesCacheDir,apiKey:gameTrackerApiKey,fetchImpl,live,...(liveMaxAgeMs!==undefined?{maxAgeMs:liveMaxAgeMs}:{})});
 const codes=createCodes({cacheDir:codesCacheDir,githubToken,fetchImpl,live:liveFeed});
 const enka=createEnka({fetchImpl,...enkaOptions});
 async function character(id,{refresh=false,signal}={}){
  try{return await catalog.get('characters',id);}
  catch(err){if(err.code!=='NOT_FOUND'||!refresh)throw err;await data.sync({signal});return catalog.get('characters',id);}
 }
 async function search(query,{refresh=false,signal,...options}={}){if(refresh)await data.sync({signal});return catalog.search(query,options);}
 const characters=Object.freeze({get:character,list:async()=>Promise.all((await data.list()).filter(p=>p.startsWith('characters/')&&p.endsWith('.json')).map(p=>data.get(p))),search:(q,options={})=>search(q,{...options,category:'characters'})});
 return Object.freeze({watch:options=>codes.watch(options),live:liveFeed,About:()=>data.get('meta.json'),character,characters,search,codes,data,enka,player:enka.player});
}
module.exports={createZenlessZoneZero};

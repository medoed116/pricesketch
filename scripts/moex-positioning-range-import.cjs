'use strict';
const fs=require('node:fs');
const path=require('node:path');
const ASSETS=Object.freeze([
 {secId:'IMOEXF',assetCode:'IMOEX',label:'Индекс МосБиржи'},
 {secId:'CNYRUBF',assetCode:'CNY',label:'Юань / рубль'},
 {secId:'USDRUBF',assetCode:'Si',label:'Доллар / рубль'}
]);
const REQUIRED=['tradedate','asset','is_fiz','persons_long','persons_short','open_position_long','open_position_short','oichange_long','oichange_short'];
const integer=(n,allowNegative=false)=>Number.isSafeInteger(n)&&(allowNegative||n>=0);
function parseAsset(meta,payload){
 const section=payload&&payload.open_positions;
 if(!section||!Array.isArray(section.columns)||!Array.isArray(section.data))throw Error(meta.secId+': invalid open_positions section');
 const ix=Object.fromEntries(section.columns.map((k,i)=>[k,i]));
 for(const k of REQUIRED)if(!Number.isInteger(ix[k]))throw Error(meta.secId+': missing column '+k);
 const byDate=new Map();
 for(const row of section.data){
  if(!Array.isArray(row)||row.length<section.columns.length)throw Error(meta.secId+': malformed row');
  const date=row[ix.tradedate],asset=row[ix.asset],cohort=row[ix.is_fiz];
  if(typeof date!=='string'||!/^\\d{4}-\\d{2}-\\d{2}$/.test(date)||asset!==meta.assetCode||![0,1].includes(cohort))throw Error(meta.secId+': invalid date, asset or cohort');
  const values={};
  for(const k of REQUIRED.slice(3)){
   const v=row[ix[k]],allowNegative=k.startsWith('oichange_');
   if(!integer(v,allowNegative))throw Error(meta.secId+': invalid '+k+' on '+date);
   values[k]=v;
  }
  const cohorts=byDate.get(date)||new Map();
  if(cohorts.has(cohort))throw Error(meta.secId+': duplicate cohort row on '+date);
  cohorts.set(cohort,values);byDate.set(date,cohorts);
 }
 const records=[];
 for(const [date,cohorts] of [...byDate].sort((a,b)=>a[0].localeCompare(b[0]))){
  const fiz=cohorts.get(1)||null,jur=cohorts.get(0)||null,complete=!!fiz&&!!jur;
  const observedLong=(fiz?.open_position_long||0)+(jur?.open_position_long||0);
  const observedShort=(fiz?.open_position_short||0)+(jur?.open_position_short||0);
  if(complete&&observedLong!==observedShort)throw Error(meta.secId+': aggregate Long/Short mismatch on '+date);
  const value=(r,k)=>r?r[k]:null;
  records.push({
   date,secId:meta.secId,assetCode:meta.assetCode,
   longFiz:value(fiz,'open_position_long'),shortFiz:value(fiz,'open_position_short'),
   personsLongFiz:value(fiz,'persons_long'),personsShortFiz:value(fiz,'persons_short'),
   oiChangeLongFiz:value(fiz,'oichange_long'),oiChangeShortFiz:value(fiz,'oichange_short'),
   longJur:value(jur,'open_position_long'),shortJur:value(jur,'open_position_short'),
   personsLongJur:value(jur,'persons_long'),personsShortJur:value(jur,'persons_short'),
   oiChangeLongJur:value(jur,'oichange_long'),oiChangeShortJur:value(jur,'oichange_short'),
   cohortsComplete:complete,missingCohorts:complete?[]:[fiz?'jur':'fiz'],
   observedLongTotal:observedLong,observedShortTotal:observedShort,
   longTotal:complete?observedLong:null,shortTotal:complete?observedShort:null,
   grossSides:complete?observedLong+observedShort:null,openInterest:complete?observedLong:null
  });
 }
 return records;
}
function buildArchive(inputDir,outputDir,checkedAt=new Date().toISOString()){
 fs.mkdirSync(outputDir,{recursive:true});
 const manifest={version:2,method:'moex-iss-forts-openpositions-range-v1',source:'MOEX ISS statistics futures FORTS openpositions',sourceUrlTemplate:'https://iss.moex.com/iss/statistics/engines/futures/markets/forts/openpositions/{asset}.json',granularity:'daily',checkedAt,instruments:{}};
 let total=0;
 for(const meta of ASSETS){
  const input=path.join(inputDir,meta.assetCode+'.json');
  const payload=JSON.parse(fs.readFileSync(input,'utf8'));
  const records=parseAsset(meta,payload);
  if(!records.length)throw Error(meta.secId+': empty history response');
  const years=new Map();
  for(const record of records){const year=record.date.slice(0,4);if(!years.has(year))years.set(year,[]);years.get(year).push(record);}
  const info={firstDate:records[0].date,lastDate:records.at(-1).date,tradingDates:records.length,sourceRows:payload.open_positions.data.length,incompleteCohortDates:records.filter(r=>!r.cohortsComplete).map(r=>r.date),files:[]};
  for(const [year,items] of years){
   const dir=path.join(outputDir,meta.secId);fs.mkdirSync(dir,{recursive:true});
   const file=year+'.json',target=path.join(dir,file);
   const obj={version:2,method:manifest.method,granularity:'daily',secId:meta.secId,assetCode:meta.assetCode,year:Number(year),records:items};
   fs.writeFileSync(target,JSON.stringify(obj)+'\\n');
   info.files.push({path:meta.secId+'/'+file,records:items.length,bytes:fs.statSync(target).size});
  }
  manifest.instruments[meta.secId]=info;total+=records.length;
 }
 manifest.recordCount=total;
 fs.writeFileSync(path.join(outputDir,'manifest.json'),JSON.stringify(manifest,null,2)+'\\n');
 return manifest;
}
if(require.main===module){
 const [inputDir='moex-range-probe',outputDir='moex-history-archive']=process.argv.slice(2);
 try{const m=buildArchive(inputDir,outputDir);console.log(JSON.stringify({recordCount:m.recordCount,instruments:m.instruments},null,2));}
 catch(e){console.error(e.message);process.exitCode=1;}
}
module.exports={ASSETS,parseAsset,buildArchive};

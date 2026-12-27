import {
 soilAssessment,
 tariffSegments,
 energySplit,
 energyReport,
 nextEvaluation,
 preview
} from './lib/regras.mjs'

const results=[]

function test(name,fn){
 try {
  if(fn()!==true)throw Error('Resultado divergente')
  results.push({name,pass:true})
 }
 catch(e){
  results.push({name,pass:false,reason:e.message})
 }
}

const reject=fn=>{
 try{fn();return false}
 catch{return true}
}

const at=Date.parse('2026-12-27T22:00:00-03:00')

const layers=[
 {depthCm:15,dry:100,field:300,min:0,max:4095},
 {depthCm:40,dry:900,field:500,min:0,max:4095}
]

const readings=[
 {at,raw:210,valid:true},
 {at,raw:680,valid:true}
]

const rules={
 blocks:[
  {start:'21:30',end:'06:00'},
  {start:'12:00',end:'13:30'},
  {start:'18:00',end:'19:00'}
 ],
 soilPct:55,
 rainMm:8
}

const assessment=(par={})=>preview({
 at,
 zone:'zona-1',
 minutes:10,
 calibration:layers,
 readings,
 rules,
 rainMm:0,
 rainFresh:true,
 ...par
})

test('duas sondas • calibração normal e invertida inclusiva',
 ()=>assessment().soil.layers.every(x=>x.pct===55)&&assessment().vetoes.length===1)

test('uma camada seca permite seguir',
 ()=>!assessment({readings:[{...readings[0],raw:120},readings[1]]}).vetoes.length)

test('ausência total mantém agenda e alerta',()=>{
 const v=assessment({readings:null})
 return !v.vetoes.length&&v.alerts.length===2
})

for(const [label,r] of Object.entries({
 ausente:null,
 invalida:{raw:NaN},
 fora:{raw:4096},
 semQualidade:{valid:false},
 vencida:{at:at-900000},
 futura:{at:at+1}
})){
 test('solo '+label+' não cria veto',()=>{
  const v=assessment({
   readings:[r?{...readings[0],...r}:null,readings[1]]
  })
  return !v.vetoes.length&&v.alerts.length===1
 })
}

test('falha de calibração avisa',
 ()=>!assessment({calibration:[layers[0],{...layers[1],dry:500}]}).soil.veto)

test('zero válido é diferente de ausência',
 ()=>assessment({readings:[{at,raw:0,valid:true},readings[1]]}).alerts.length===0)

test('chuva mantém veto quando solo ausente',
 ()=>assessment({readings:[],rainMm:8}).vetoes.length===1)

test('previsão vencida mantém veto quando solo ausente',
 ()=>assessment({readings:[],rainFresh:false}).vetoes.length===1)

test('operador registra exceção de solo',()=>{
 const x=assessment({source:'operador',overrideSoil:true})
 return !x.vetoes.length&&x.audit.source==='operador'&&x.audit.soilPct[0]===55
})

test('Muse não pode ignorar solo',
 ()=>reject(()=>assessment({source:'muse',overrideSoil:true})))

test('janela simples legada',
 ()=>energySplit(rules.blocks[0],at,at+60000,60).insideKwh===1)

test('até três blocos cruzando meia noite',
 ()=>energySplit(rules,at,at+86400000,1).insideKwh===11)

test('proíbe quatro blocos',
 ()=>reject(()=>tariffSegments({blocks:[...rules.blocks,rules.blocks[0]]})))

test('sobreposição na madrugada',
 ()=>reject(()=>tariffSegments({
  blocks:[rules.blocks[0],{start:'05:45',end:'06:15'}]
 })))

test('hora vazia',
 ()=>reject(()=>tariffSegments({start:'06:00',end:'06:00'})))

test('intervalo adjacente sem dupla contagem',
 ()=>energySplit({
  blocks:[
   {start:'22:00',end:'22:30'},
   {start:'22:30',end:'23:00'}
  ]
 },at,at+3600000,1).insideKwh===1)

test('início exato do bloco incluso',
 ()=>assessment({at:at-1800000,readings:[]}).inside)

test('fim exato do bloco excluído e alerta',()=>{
 const x=assessment({at:at+8*3600000,readings:[]})
 return !x.inside&&x.alerts.some(s=>s.includes('tarifa'))&&x.vetoes.length===1
})

test('margem de dez segundos',
 ()=>!assessment({at:at+470*60000}).fits)

test('partida manual fora de bloco',()=>{
 const v=assessment({
  source:'operador',
  at:at+9*3600000,
  readings:[]
 })
 return !v.vetoes.length&&v.alerts.some(a=>a.includes('tarifa'))
})

test('estimativas por bomba com duplicata',()=>{
 const a={
  uid:'a',
  pump:'well',
  powerKw:2,
  rules,
  start:at-3600000,
  end:at
 }
 const b={
  uid:'b',
  pump:'irrigation',
  powerKw:1,
  rules,
  start:at,
  end:at+1800000
 }
 const t=energyReport([a,b,a],at-3600000,at+3600000)
 return t.well.insideKwh===1&&
  t.well.outsideKwh===1&&
  t.irrigation.insideKwh===0.5&&
  t.irrigation.outsideKwh===0
})

test('sem potência não inventa energia',
 ()=>energySplit(rules,at,at+1).insideKwh===null)

test('próxima avaliação na virada da semana',
 ()=>nextEvaluation({
  items:[{
   days:[1],
   time:'00:10',
   minutes:5,
   zone:'zona-2',
   enabled:true
  }]
 },at).at===at+130*60000)

function finish(){
 const failed=results.filter(r=>!r.pass)
 if(failed.length)console.table(failed)
 console.log(
  results.length-failed.length,
  'aprovados de',
  results.length
 )
 if(failed.length)process.exitCode=1
}

finish()

export {
 test,
 results,
 at,
 layers,
 readings,
 rules,
 finish
}

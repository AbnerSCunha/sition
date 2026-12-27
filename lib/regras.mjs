// Sition 0.5.0 • regras de avaliação e contabilização sem dependências.
// Não há acionamento de hardware neste módulo. Todos os instantes civis em milissegundos UTC.
const MIN=60000, DAY=1440*MIN, SHIFT=180*MIN
const finite=Number.isFinite
const int=Number.isSafeInteger
const ok=(condition,message)=>{if(!condition)throw new RangeError(message)}
const clock=t=>{
 ok(typeof t==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(t),'Hora inválida')
 return (Number(t.slice(0,2))*60+Number(t.slice(3)))*MIN
}
const localMidnight=t=>Math.floor((t-SHIFT)/DAY)*DAY+SHIFT

// A escala representa a fração entre dois pontos locais, sem unidade de volume.
export function soilAssessment(readings,calibration,limit,at){
 ok(int(at)&&at>=0&&int(limit)&&limit>=1&&limit<=100,'Relógio ou limite inválido')
 const layers=[0,1].map(i=>{
  const c=calibration?.[i], r=readings?.[i]
  const invalid=reason=>({index:i,pct:null,reason})
  if(!c||![c.dry,c.field].every(finite)||c.field===c.dry||!finite(c.depthCm)||c.depthCm<=0||
    (i===1&&c.depthCm<=calibration[0]?.depthCm))return invalid('calibração inválida')
  if(!r)return invalid('leitura ausente')
  if(!int(r.at)||r.at>at||at-r.at>=15*MIN)return invalid('leitura vencida ou sem hora válida')
  if(!finite(c.min)||!finite(c.max)||c.min>=c.max||[c.dry,c.field].some(x=>x<c.min||x>c.max))
    return invalid('calibração fora de faixa')
  if(r.valid!==true||!finite(r.raw)||r.raw<c.min||r.raw>c.max)
    return invalid('leitura inválida')
  const value=100*(r.raw-c.dry)/(c.field-c.dry)
  if(!finite(value))return invalid('calibração inconsistente')
  return {index:i,depthCm:c.depthCm,pct:Math.min(100,Math.max(0,value)),reason:null}
 })
 const alerts=layers.filter(l=>l.reason).map(l=>'Camada '+(l.index+1)+' • '+l.reason+'. Agenda sem veto do solo.')
 const veto=alerts.length===0&&layers.every(l=>l.pct>=limit)
 return {layers,alerts,veto,reason:veto?'As duas profundidades atingiram o limite de umidade.':
   alerts.length?'Umidade incompleta. Seguir as demais regras.':'Pelo menos uma profundidade pede água.'}
}

// Compatível com a janela simples anterior e horários que passam pela meia-noite.
// Calcula a união dos trechos contíguos. Sobreposições são erro de configuração.
export function tariffSegments(rules){
 const list=rules?.blocks??[rules]
 ok(Array.isArray(list)&&list.length>=1&&list.length<=3,'Escolha de um a três blocos')
 const split=[]
 for(const item of list){
  const a=clock(item?.start),b=clock(item?.end)
  ok(a!==b,'Início e fim iguais')
  if(a<b)split.push([a,b])
  else{split.push([a,DAY]);if(b)split.push([0,b])}
 }
 const segments=[]
 for(const [a,b] of split.sort((x,y)=>x[0]-y[0])){
  const last=segments.at(-1)
  ok(!last||a>=last[1],'Blocos tarifários sobrepostos')
  if(last&&last[1]===a)last[1]=b
  else segments.push([a,b])
 }
 return segments
}

export function energySplit(rules,start,end,powerKw=null){
 ok(int(start)&&int(end)&&end>start&&end-start<=7*DAY,'Intervalo inválido')
 ok(powerKw===null||(finite(powerKw)&&powerKw>0),'Potência inválida')
 const blocks=tariffSegments(rules)
 let inside=0
 for(let day=localMidnight(start);day<end;day+=DAY){
  for(const [a,b] of blocks)inside+=Math.max(0,Math.min(end,day+b)-Math.max(start,day+a))
 }
 const outside=end-start-inside
 const kwh=ms=>powerKw===null?null:powerKw*ms/3600000
 return {insideMs:inside,outsideMs:outside,insideKwh:kwh(inside),outsideKwh:kwh(outside)}
}

export function energyReport(rows,from,to){
 const totals=Object.fromEntries(['well','irrigation'].map(p=>[p,{insideMs:0,outsideMs:0,insideKwh:0,outsideKwh:0,unknownMs:0}]))
 const seen=new Set()
 ok(int(from)&&int(to)&&to>from,'Período inválido')
 for(const row of rows){
  ok(typeof row?.uid==='string'&&row.uid.length>0&&Object.hasOwn(totals,row.pump)&&int(row.start)&&int(row.end)&&row.end>row.start,'Registro de ciclo inválido')
  if(seen.has(row.uid))continue
  seen.add(row.uid)
  const a=Math.max(from,row.start),b=Math.min(to,row.end)
  if(a>=b)continue
  const sum=totals[row.pump]
  if(!row.rules){sum.unknownMs+=b-a;sum.insideKwh=sum.outsideKwh=null;continue}
  const v=energySplit(row.rules,a,b,row.powerKw??null)
  for(const k of Object.keys(v))sum[k]=sum[k]===null||v[k]===null?null:sum[k]+v[k]
 }
 return totals
}

export function nextEvaluation(plan,at){
 ok(int(at)&&at>=0,'Hora inválida')
 let next=null
 const midnight=localMidnight(at)
 const day=new Date(midnight).getUTCDay()||7
 for(const item of plan.items){
  if(!item.enabled)continue
  for(const d of item.days){
   ok(int(d)&&d>=1&&d<=7,'Dia inválido')
   let candidate=midnight+((d-day+7)%7)*DAY+clock(item.time)
   if(candidate<=at)candidate+=7*DAY
   if(!next||candidate<next.at)next={at:candidate,zone:item.zone,minutes:item.minutes}
  }
 }
 return next
}

// Resumo informativo. A central deve verificar novamente na hora e durante o ciclo.
export function preview({at,zone,minutes,rules,readings,calibration,rainMm,rainFresh,source='agenda',overrideSoil=false}){
 ok(['zona-1','zona-2'].includes(zone)&&['agenda','operador','muse'].includes(source),'Zona ou origem inválida')
 ok(int(minutes)&&minutes>=1&&minutes<=60&&typeof overrideSoil==='boolean','Duração ou opção inválida')
 ok(rules&&int(rules.rainMm)&&rules.rainMm>0,'Limite de chuva inválido')
 ok(!overrideSoil||source==='operador','Somente o operador pode ignorar o veto de umidade')
 const soil=soilAssessment(readings,calibration,rules.soilPct,at)
 const alerts=[...soil.alerts],vetoes=[]
 const inside=energySplit(rules,at,at+1).insideMs===1
 const fits=energySplit(rules,at,at+minutes*MIN+10000).outsideMs===0
 if(source==='agenda'){
  if(!fits&&rules.tariffMode!=='alert')vetoes.push(inside?'Ciclo não cabe na tarifa com 10 s de margem.':'Fora da janela tarifária.')
  if(rainFresh!==true||!finite(rainMm)||rainMm<0)vetoes.push('Previsão ausente, inválida ou vencida.')
  else if(rainMm>=rules.rainMm)vetoes.push('Chuva prevista no limite ou acima.')
 }
 if(!inside)alerts.push('Início fora da tarifa de irrigante.')
 if(soil.veto&&!overrideSoil)vetoes.push(soil.reason)
 const audit=overrideSoil?{at,zone,source,action:'override_soil',soilPct:soil.layers.map(x=>x.pct),limit:rules.soilPct}:null
 return {at,zone,inside,fits,soil,alerts,vetoes,audit}
}

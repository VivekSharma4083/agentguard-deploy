import Papa from 'papaparse'

export const maxSize=2_000_000
const checkSize=s=>{
  if(new Blob([s]).size>maxSize)throw Error('Use a file under 2 MB.')
}
export function parseObject(text){
  checkSize(text)
  let obj
  try{obj=JSON.parse(text)}catch{throw Error('Enter valid JSON with double quotes and no trailing commas.')}
  if(!obj||Array.isArray(obj)||typeof obj!=='object'||Object.values(obj).some(v=>typeof v!=='string'))
    throw Error('Use one flat object with quoted string values.')
  if(Object.keys(obj).length>256)throw Error('Use up to 256 fields per record.')
  return obj
}
export function parseRows(text,key){
  checkSize(text)
  const src=text.replace(/^\uFEFF/,'')
  if(!src.trim())throw Error('Paste or choose a CSV file or JSON array.')
  if(!key.trim())throw Error('Choose a key field.')
  let rows
  if(/^[\s]*[\[{]/.test(src)){
    try{rows=JSON.parse(src)}catch{throw Error('Check your JSON syntax. Use an array of records.')}
    if(!Array.isArray(rows))throw Error('Wrap your records in a JSON array, or use Verify for one object.')
  }else{
    const {data,errors}=Papa.parse(src,{skipEmptyLines:true,delimiter:',',preview:1002})
    if(errors.length)throw Error('CSV error. '+errors[0].message)
    const header=data.shift()?.map(k=>k.trim())||[]
    if(!header.length||header.includes('')||new Set(header).size!==header.length)
      throw Error('CSV columns must have unique, nonempty names.')
    rows=data.map((row,i)=>{
      if(row.length!==header.length)throw Error('Row '+(i+2)+' has the wrong number of columns.')
      return Object.fromEntries(header.map((field,j)=>[field,row[j]]))
    })
  }
  if(rows.length>1000)throw Error('Use up to 1,000 rows per input.')
  const records=new Map()
  for(const [index,row] of rows.entries()){
    const bad=msg=>{throw Error('Row '+(index+1)+' '+msg)}
    if(!row||Array.isArray(row)||typeof row!=='object'||Object.keys(row).length>100||
      Object.values(row).some(v=>v!==null&&(typeof v==='object'||(typeof v==='number'&&(!Number.isFinite(v)||(Number.isInteger(v)&&!Number.isSafeInteger(v)))))))
      bad('needs a flat object with up to 100 fields. Quote large numbers.')
    const id=row[key]
    if(!Object.hasOwn(row,key)||!['string','number'].includes(typeof id)||!String(id).trim())bad('needs a value for '+key+'.')
    if(records.has(String(id)))bad('repeats a key from an earlier row.')
    records.set(String(id),row)
  }
  return records
}
export function compareRows(expected,actual){
  if(!expected.size)throw Error('The source must have at least one row.')
  const issues=[]
  const counts={changed:0,missing:0,extra:0,matched:0}
  for(const [id,row] of expected){
    const observed=actual.get(id)
    if(!observed){
      counts.missing++
      issues.push({id,kind:'missing',expected:row})
      continue
    }
    const fields=[...new Set([...Object.keys(row),...Object.keys(observed)])].filter(k=>
      !Object.hasOwn(row,k)||!Object.hasOwn(observed,k)||row[k]!==observed[k])
    if(fields.length){
      counts.changed++
      issues.push({id,kind:'changed',fields,expected:row,observed})
    }else counts.matched++
  }
  for(const [id,observed] of actual)if(!expected.has(id)){
    counts.extra++
    issues.push({id,kind:'extra',observed})
  }
  return {total:expected.size,...counts,issues}
}
export function repairedRows(actual,issues,selected){
  const copy=new Map(actual)
  for(const item of issues)if(selected.has(item.id)){
    if(item.kind==='extra')copy.delete(item.id)
    else copy.set(item.id,item.expected)
  }
  return [...copy.values()]
}

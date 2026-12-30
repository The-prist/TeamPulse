// Use only after both independent reviews have been collected. No missing scores are imputed.
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const [key,first,second]=process.argv.slice(2).map(f=>JSON.parse(readFileSync(f,'utf8').replace(/^\uFEFF/,'')))
assert(key?.answers&&key.ref&&first?.submission&&second?.submission,'Supply the key and two independent reviews')
assert.notEqual(first.submission,second.submission,'Duplicate submission')
const ids=Object.keys(key.answers).sort()
assert(ids.length)
const axes=['事实正确','要点完整','引文支持']
function align(review){
  assert.equal(review.ref,key.ref,'Different review packet')
  assert.deepEqual(review.rows.map(r=>r.id).sort(),ids)
  return Object.fromEntries(review.rows.map(r=>{
    assert.deepEqual([...key.answers[r.id]].sort(),['off','on'])
    assert.equal(r.ratings.length,2)
    for(const v of r.ratings){
      assert(Array.isArray(v)&&v.length===3&&v.every(s=>[0,1,2].includes(s)))
    }
    assert(typeof r.note==='string'&&(r.ratings.flat().every(x=>x===2)||r.note.trim()))
    return [r.id,Object.fromEntries(key.answers[r.id].map((mode,i)=>[mode,r.ratings[i]]))]
  }))
}
const reviewers=[align(first),align(second)]
const result={questions:ids.length,reviewers:2,maxScore:2,means:{},disagreements:[]}
for(const mode of ['off','on']){
  result.means[mode]=Object.fromEntries(axes.map((name,j)=>{
    let sum=0
    for(const id of ids){
      const [a,b]=reviewers.map(r=>r[id][mode][j])
      if(a!==b)result.disagreements.push({id,mode,name,a,b})
      sum+=a+b
    }
    return [name,sum/(ids.length*2)]
  }))
}
result.agreement=1-result.disagreements.length/(ids.length*2*axes.length)
console.log(JSON.stringify(result,null,2))

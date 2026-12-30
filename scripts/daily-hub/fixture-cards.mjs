const cats = ['science','history','geography','sport','technology'];
// All content below is obviously synthetic, in-memory test fixtures only.
// None of these fixtures is an editorial question or seeds a released pack.
export const trivia = cats.map((category_id,i)=>({
  id:'daily-trivia-'+String(100001+i),fact_key:'fixture-trivia-'+i,category_id,
  prompt:'Synthetic Daily Trivia fixture '+i,difficulty:'easy',
  verified_on:'2026-12-30',source:{title:'Test fixture only',url:'https://example.test/trivia'},
  options:['Choice A','Choice B','Choice C'],correct_index:i%3
}));
export const estimate = cats.map((category_id,i)=>({
  id:'num-'+String(900001+i),revision:1,fact_key:'fixture-estimate-'+i,category_id,
  difficulty:'medium',prompt:'Synthetic Daily Estimate fixture '+i,
  unit:'count',precision:0,scale:i%2?'log':'linear',min:'1',max:'101',
  step:'1',answer:'51',definition:'Test definition never visible before reveal',
  source:{title:'Synthetic source',url:'https://example.test/estimate'},
  verified_on:'2026-12-30',explanation:'Private fixture explanation',status:'active',score_version:1
}));

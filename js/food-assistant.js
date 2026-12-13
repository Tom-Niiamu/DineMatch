(()=>{
'use strict';

const CATEGORY_ALIASES=[
  {category:'local',terms:['local dishes','ghanaian','fufu','banku','waakye','kenkey','ampesi','tuo zaafi','okro stew'],broad:['local dishes','ghanaian']},
  {category:'rice',terms:['jollof','fried rice','rice'],broad:['rice']},
  {category:'grill',terms:['grilled','grill','bbq','barbecue','wings'],broad:['grill']},
  {category:'fast',terms:['fast food','burger','meat pie'],broad:['fast food']},
  {category:'veg',terms:['vegetarian','vegan','vegetable','salad'],broad:['vegetarian','vegan']},
  {category:'conti',terms:['continental','pizza','spring roll','shrimp'],broad:['continental']}
];
const STOP_WORDS=new Set(['i','im','id','like','want','would','love','to','eat','order','get','me','please','some','a','an','the','for','with','and','or','that','is','am','can','could','you','craving','looking','find','show','food','dish','dishes','meal','local','near','nearby','in','at','from','under','below','less','than','up','within','no','more','not','over','above','exceeding','budget','of','my','max','maximum','around','about','cedis','cedi','ghana','ghanaian','gh','ghc','ghs']);
const NUMBER_WORDS={
  zero:0,one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,
  eleven:11,twelve:12,thirteen:13,fourteen:14,fifteen:15,sixteen:16,seventeen:17,eighteen:18,nineteen:19,
  twenty:20,thirty:30,forty:40,fifty:50,sixty:60,seventy:70,eighty:80,ninety:90
};
const NUMBER_WORD_PATTERN='(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand)';

function amountValue(value){
  if(/^\d+(?:\.\d+)?$/.test(value))return Number(value);
  let total=0,current=0,found=false;
  for(const word of value.toLocaleLowerCase().split(/[\s-]+/)){
    if(word==='and')continue;
    if(Object.prototype.hasOwnProperty.call(NUMBER_WORDS,word)){
      current+=NUMBER_WORDS[word];found=true;
    }else if(word==='hundred'){
      current=(current||1)*100;found=true;
    }else if(word==='thousand'){
      total+=(current||1)*1000;current=0;found=true;
    }else return null;
  }
  return found?total+current:null;
}

function interpretFoodRequest(request,categoryIds,neighbourhoods,cityName){
  const text=String(request||'').toLocaleLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
  const amount=`(?:\\d+(?:\\.\\d+)?|${NUMBER_WORD_PATTERN}(?:[\\s-]+(?:and[\\s-]+)?${NUMBER_WORD_PATTERN})*)`;
  const operator='(?:under|below|less than|up to|within|no more than|not (?:over|above|exceeding)|budget(?:\\s+(?:(?:of|is|about|around|up to|i have))){0,2}|maximum(?:\\s+of)?|max(?:imum)?(?:\\s+of)?|for|i have)';
  const currency='(?:ghs?\\s*|gh\\s*₵\\s*|₵\\s*)?';
  const prefixed=text.match(new RegExp(`\\b(${operator})\\s+${currency}(${amount})(?:\\s*(?:ghana(?:ian)?\\s+)?cedis?)?\\b`,'i'));
  const currencyAmount=text.match(new RegExp(`(?:\\bghs?\\s*|gh\\s*₵\\s*|₵\\s*)(${amount})\\b`,'i'));
  const cediAmount=text.match(new RegExp(`(${amount})\\s*(?:ghana(?:ian)?\\s+)?cedis?\\b`,'i'));
  const reverseCap=text.match(new RegExp(`(${amount})\\s+(or less|and under)\\b`,'i'));
  const amountMatch=prefixed?prefixed[2]:currencyAmount?currencyAmount[1]:cediAmount?cediAmount[1]:reverseCap?reverseCap[1]:null;
  const maxPrice=amountMatch===null?null:amountValue(amountMatch);
  const operatorText=prefixed?prefixed[1]:'';
  const priceExclusive=/^(under|below|less than)$/i.test(operatorText)||(!!reverseCap&&/and under/i.test(reverseCap[2]));
  const enabledCategories=new Set(categoryIds);
  const aliases=CATEGORY_ALIASES.filter(group=>enabledCategories.has(group.category));
  const matchedAliases=aliases.flatMap(group=>group.terms.filter(term=>text.includes(term)).map(term=>({term,category:group.category})));
  const categories=[...new Set(matchedAliases.map(item=>item.category))];
  const broadTerms=aliases.flatMap(group=>group.broad.filter(term=>text.includes(term)));
  const neighbourhood=neighbourhoods.find(name=>text.includes(name.toLocaleLowerCase()))||null;
  const mentionedLocations=neighbourhoods.filter(name=>text.includes(name.toLocaleLowerCase()));
  if(cityName&&text.includes(cityName.toLocaleLowerCase()))mentionedLocations.push(cityName);
  const removeTerms=[...broadTerms,...mentionedLocations].filter(Boolean).sort((a,b)=>b.length-a.length);
  let keywords=text;
  if(amountMatch)keywords=keywords.replace(amountMatch,' ');
  if(operatorText)keywords=keywords.replace(operatorText,' ');
  removeTerms.forEach(term=>{keywords=keywords.replace(new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'gi'),' ')});
  const terms=keywords.replace(/gh₵|₵|ghc|\d+(?:\.\d+)?/g,' ').split(/[^a-z]+/).filter(term=>
    term.length>1&&!STOP_WORDS.has(term)&&!Object.prototype.hasOwnProperty.call(NUMBER_WORDS,term)&&term!=='hundred'&&term!=='thousand');
  return {maxPrice,priceExclusive,categories,neighbourhood,terms};
}

function findMeals(request,places,{categoryIds=[],neighbourhoods=[],cityId,cityName='',defaultArea=null,limit=6}={}){
  const intent=interpretFoodRequest(request,categoryIds,neighbourhoods,cityName);
  const area=intent.neighbourhood||defaultArea;
  const results=[];
  (places||[]).filter(place=>place.directoryRecord&&place.location&&place.location.cityId===cityId&&
    (!area||place.area===area)).forEach(place=>{
    (place.menu||[]).forEach(meal=>{
      if(intent.categories.length&&!intent.categories.includes(meal.categoryId))return;
      if(typeof meal.price!=='number'||!Number.isFinite(meal.price))return;
      if(intent.maxPrice!==null&&(intent.priceExclusive?meal.price>=intent.maxPrice:meal.price>intent.maxPrice))return;
      const searchable=[meal.name,meal.description,...(meal.ingredients||[])].filter(Boolean).join(' ').toLocaleLowerCase();
      if(intent.terms.length&&!intent.terms.every(term=>searchable.includes(term)))return;
      results.push({place,meal});
    });
  });
  return results.sort((a,b)=>
    a.meal.price-b.meal.price||
    (a.meal.priceStatus==='verified'?0:1)-(b.meal.priceStatus==='verified'?0:1)||
    a.place.name.localeCompare(b.place.name)).slice(0,limit);
}

window.DineMatchFoodAssistant=Object.freeze({findMeals});
})();

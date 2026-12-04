import test from 'node:test';
import assert from 'node:assert/strict';
import {coverageMatch, distanceKm, findPlace, identifyLocations, nearbyPlaces, searchPlaces} from '../public/geo.mjs';
import {snapshot} from '../lib/snapshot.mjs';

function centre(query) {
  const result = searchPlaces(query)[0];
  assert.ok(result, query);
  return result;
}
const area = (query,radiusKm=10) => ({center:centre(query),radiusKm,includeBroad:false});
const item = (title,details={}) => ({title,source:'CBC News',...details});

test('search covers all provinces and territories and preserves accented names and distinctions', () => {
  for (const [query, province] of [
    ['Calgary Alberta','AB'],['Burnaby, B.C.','BC'],['Winnipeg','MB'],['Saint John','NB'],
    ["St. John’s Newfoundland",'NL'],['Halifax NS','NS'],['Yellowknife','NT'],['Rankin Inlet','NU'],
    ['London Ontario','ON'],['Charlottetown PEI','PE'],['Quebec City','QC'],['Regina, SK','SK'],['Whitehorse, Yukon','YT'],
  ]) assert.equal(centre(query).province,province,query);
  assert.equal(centre('Montreal').name,'Montréal');
  assert.equal(centre('Québec City').name,'Québec');
  assert.equal(centre('Sudbury, ON').name,'Greater Sudbury');
  assert.equal(centre('Port Credit ON').province,'ON');
  assert.equal(findPlace(centre('Vaughan ON').id).name,'Vaughan');
  assert.equal(findPlace('missing'),null);
  assert.deepEqual(searchPlaces('xyzxyz unseen'),[]);
  assert.deepEqual(searchPlaces('Toronto',0),[]);
});

test('local matching honours actual radius, distinct chosen centres and national candidates', () => {
  const notice=item('Ontario expands homelessness funding in Guelph, Ontario');
  const toronto=area('Toronto, ON'),guelph=area('Guelph ON'),london=area('London ON');
  assert.equal(coverageMatch(notice,guelph).type,'local');
  assert.equal(coverageMatch(notice,toronto).type,'outside');
  assert.equal(coverageMatch(notice,london).type,'outside');
  const boundary=distanceKm(toronto.center,guelph.center);
  assert.ok(boundary>60 && boundary<75);
  assert.equal(coverageMatch(notice,{...toronto,radiusKm:boundary-0.05}).type,'outside');
  assert.equal(coverageMatch(notice,{...toronto,radiusKm:boundary+0.05}).type,'local');
  assert.equal(coverageMatch(item('Calgary opens a new shelter in Alberta'),area('Calgary')).type,'local');
  assert.equal(coverageMatch(notice,area('Calgary',250)).type,'outside');
});

test('nearby centres are ranked by true distance and support a wide query radius', () => {
  const selected=area('London ON',25);
  const close=nearbyPlaces(selected,80);
  assert.equal(close[0].id,selected.center.id);
  assert.ok(close.every((p,i)=>p.distanceKm<=25 && (!i || close[i-1].distanceKm<=p.distanceKm)));
  const wide=nearbyPlaces({...selected,radiusKm:250},Infinity);
  assert.ok(wide.some(p=>p.name==='Toronto'));
  assert.ok(!close.some(p=>p.name==='Toronto'));
});

test('regional grants use labelled service communities, while specific sites retain their location', () => {
  const cases = [
    ['Peel Region opens applications for homelessness programs','Mississauga, ON','Peel Region'],
    ['York Region approves shelter funding','Vaughan ON','York Region'],
    ['Guelph-Wellington reviews Reaching Home grants','Guelph ON','Guelph–Wellington'],
    ['Waterloo Region expands funding for shelters','Cambridge ON','Waterloo Region'],
    ['Metro Vancouver considers a regional shelter budget','Burnaby BC','Metro Vancouver'],
    ['Quinte area homelessness services receive funding','Belleville ON','Quinte area'],
  ];
  for(const [title,query,label] of cases) {
    const match=coverageMatch(item(title),area(query,1));
    assert.equal(match.type,'local',label); assert.equal(match.regional,true,label);
    assert.equal(match.label,label); assert.equal(match.place.scope,'regional');
  }
  const single=item('Peel Region funds a shelter in Brampton');
  assert.equal(coverageMatch(single,area('Brampton',2)).regional,false);
  assert.equal(coverageMatch(single,area('Mississauga ON',2)).type,'outside');
});

test('federal and provincial scope requires evidence it applies beyond a local site', () => {
  const canada=coverageMatch(item('New grants for homelessness services across Canada'),area('Halifax'));
  assert.deepEqual(canada,{type:'broad',label:'Canada-wide'});
  const province=item('Shelter grants are available across Ontario');
  assert.deepEqual(coverageMatch(province,area('Thunder Bay ON')),{type:'broad',label:'Ontario-wide'});
  assert.equal(coverageMatch(province,area('Halifax')).type,'outside');
  const ottawa=area('Ottawa',5);
  const award=item('Ottawa announces federal funds for a shelter in Vancouver',{regions:['Canada'],level:'Federal'});
  assert.equal(coverageMatch(award,ottawa).type,'outside');
  assert.equal(coverageMatch(award,area('Vancouver BC')).type,'local');
  assert.equal(coverageMatch(item('A shelter receives a new grant',{source:'Government of Canada',regions:['Canada'],level:'Federal'}),ottawa).type,'outside');
  assert.equal(coverageMatch(item('Shelter programs secure public funding',{source:'City of London',sourceId:'london',regions:['London']}),area('London Ontario')).type,'outside');
  assert.equal(coverageMatch(item('City of Ottawa funds a local emergency shelter'),ottawa).type,'local');
  for (const id of ['archive-york-encampment-agreement-2025','archive-toronto-wardlaw-opening']) {
    const record=snapshot.items.find(s=>s.id===id);
    assert.equal(coverageMatch(record,ottawa).type,'outside',id);
  }
  const york=snapshot.items.find(s=>s.id==='archive-york-encampment-agreement-2025');
  assert.equal(coverageMatch(york,area('Vaughan ON')).regional,true);
});

test('the selected area does not turn an ambiguous or foreign report into a Canadian event', () => {
  assert.deepEqual(identifyLocations(item('New shelter opens in Richmond')),[]);
  const richmond=item('Emergency shelter grants announced in Richmond, BC');
  assert.equal(coverageMatch(richmond,area('Richmond BC')).type,'local');
  assert.equal(coverageMatch(richmond,area('Richmond ON')).type,'outside');
  for(const title of ['Shelter funding cuts in London, England','Housing grants for London boroughs in the United Kingdom','Vancouver, Washington state shelter wins grant']) {
    assert.equal(identifyLocations(item(title)).length,0,title);
  }
  assert.equal(coverageMatch(item('Council funds shelter in London, Ontario'),area('London Ontario')).type,'local');
  assert.equal(coverageMatch(item('Officials announce shelter in Saint John, New Brunswick'),area("St. John’s NL")).type,'outside');
  assert.equal(coverageMatch(item('Québec City expands emergency shelter funding'),area('Quebec City')).type,'local');
  assert.equal(coverageMatch(item('Quebec government funds a shelter in Montréal'),area('Quebec City')).type,'outside');
});

test('local news uses the location of the project or incident over a reporting agency or service region', () => {
  const police=item('Man charged in scam that sought $94,000 from Hamilton shelter: police',{
    summary:"Peel Regional Police say they have charged a man in a scam that took money from a shelter in Hamilton.",
  });
  assert.deepEqual(identifyLocations(police).map(p => p.name),['Hamilton']);
  assert.equal(coverageMatch(police,area('Mississauga ON',25)).type,'outside');
  const tour=item('Waterloo Region offering public tours of new shelter on Tuesday',{
    summary:'The shelter is located on the border of the City of Waterloo and Wilmot Township.',
  });
  const waterloo=coverageMatch(tour,area('Guelph ON',25));
  assert.equal(waterloo.place.name,'Waterloo');
  assert.equal(waterloo.regional,false);
  assert.ok(waterloo.distanceKm>22 && waterloo.distanceKm<24);
  const hub=snapshot.items.find(record=>record.id==='archive-peel-hub-2026-11-30');
  const brampton=coverageMatch(hub,area('Mississauga ON',25));
  assert.equal(brampton.place.name,'Brampton');
  assert.equal(brampton.regional,false);
  assert.ok(brampton.distanceKm>14 && brampton.distanceKm<16);
});

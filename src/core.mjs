export const DB_VERSION='synthetic-demo-2026-12-27-v1';
export const FOOD={rice:{label:'熟白飯',kcal:130,p:2.7,c:28,f:.3},chicken:{label:'熟雞胸',kcal:165,p:31,c:0,f:3.6},veg:{label:'熟蔬菜',kcal:35,p:2,c:6,f:.4},noodles:{label:'熟麵',kcal:140,p:4,c:27,f:2},oil:{label:'食油（示範）',kcal:900,p:0,c:0,f:100},drink:{label:'含糖飲品（示範）',kcal:40,p:0,c:10,f:0},egg:{label:'熟雞蛋',kcal:155,p:13,c:1.1,f:11},tofu:{label:'豆腐',kcal:80,p:8,c:2,f:4.5}};
const FIX={rice:[['rice',150,100,200],['chicken',120,80,160],['veg',80,40,120]],noodles:[['noodles',220,150,300]],drink:[['drink',250,180,330]]};
export const fixture=(key='rice')=>FIX[key].map(([foodId,grams,low,high],i)=>({id:'item-'+i,foodId,grams,low,high,source:'synthetic fixture'}));
export function calculate(items){return items.reduce((sum,i)=>{if(!Number.isFinite(i.grams)||i.grams<0||i.grams>3000||!Object.hasOwn(FOOD,i.foodId))throw Error('食物或克數不合理');for(const k of ['kcal','p','c','f'])sum[k]+=FOOD[i.foodId][k]*i.grams/100;return sum;},{kcal:0,p:0,c:0,f:0});}
export const currentItems=m=>m.confirmedItems??m.analysis?.items??[];
export const dayTotal=(meals,day)=>calculate(meals.filter(m=>m.day===day&&['ready','confirmed'].includes(m.state)).flatMap(currentItems));
export function mockAnalysis(key='rice'){return {version:'fixture-v2',model:'mock-no-ai',dbVersion:DB_VERSION,items:fixture(key),createdAt:new Date().toISOString(),questions:[],note:'固定合成餐單，不係從影像辨認'};}
export function mockProcess(m){if(!['queued','analyzing'].includes(m.state))return m;return {...m,state:'ready',analysis:mockAnalysis(m.fixture||'rice')};}
export function confirmMeal(m,items){if(!['ready','confirmed'].includes(m.state))throw Error('not ready');calculate(items);return {...m,state:'confirmed',revision:m.revision+1,confirmedItems:structuredClone(items),revisions:[...(m.revisions||[]),{at:new Date().toISOString(),before:structuredClone(currentItems(m)),after:structuredClone(items),source:'user correction'}]};}
export function mealRange(items){return ['low','high'].map(k=>calculate(items.map(i=>({...i,grams:i[k]??i.grams}))).kcal);}
export function duplicateMeal(rows,day,hash){return rows.find(m=>m.day===day&&m.hash===hash);}
export function editedItem(i,foodId,grams){if(foodId===i.foodId&&grams===i.grams)return {...i};return {...i,foodId,grams,low:grams,high:grams,source:'user correction'};}

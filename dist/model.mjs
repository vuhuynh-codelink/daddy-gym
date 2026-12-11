export const DAYS = ['Thứ 2','Thứ 3','Thứ 4','Thứ 5','Thứ 6','Thứ 7','Chủ nhật'];
export const MUSCLES = ['Ngực','Lưng','Vai','Tay trước','Tay sau','Đùi trước','Đùi sau','Mông','Bắp chân','Bụng','Khác'];
export const GOALS = ['Recomposition','Tăng cơ','Giảm mỡ','Duy trì'];
const legacyMealNames = ['Trước tập / sáng','Bữa trưa','Bữa phụ','Bữa tối'];
export const foodMealName = entry => entry.meal_name ?? legacyMealNames[entry.meal];
const exercise = (id,name,muscle,sets,reps,rest,cue) => ({id,name,muscle,sets,reps,rest,cue});
const day = (id,weekDay,name,note,exercises) => ({id,weekDay,name,note,exercises});
export const initial = () => ({
  version:1, goal:GOALS[0], targets:null, workouts:[], foods:[],
  days:[
    day('chest-a',0,'Ngực A','Ưu tiên ngực trên. Khởi động và lên tạ qua vài set nhẹ trước set làm việc.',[
      exercise('incline-smith','Incline Smith press','Ngực',3,'8–10','2–3 phút','Hạ thanh có kiểm soát. Có thể đổi sang incline machine press.'),
      exercise('decline','Decline press machine','Ngực',2,'8–12','2–3 phút','Điều chỉnh ghế để đường đẩy thoải mái.'),
      exercise('pec-deck','Pec deck','Ngực',2,'12–15','1–2 phút','Khép tay theo vòng cung và kiểm soát pha mở.'),
      exercise('lateral-a','Cable lateral raise','Vai',2,'12–15','1–2 phút','Nâng bằng khuỷu, giữ thân ổn định.'),
      exercise('pushdown','Rope pushdown','Tay sau',2,'10–15','1–2 phút','Giữ cánh tay gần thân.'),
    ]),
    day('back-a',1,'Lưng A','Ưu tiên kéo dọc. Có thể thêm cardio nhẹ theo lịch của Vũ.',[
      exercise('pulldown','Lat pulldown','Lưng',3,'8–12','2–3 phút','Kéo khuỷu xuống và hạn chế ngả thân.'),
      exercise('supported-row','Chest-supported row','Lưng',3,'8–12','2–3 phút','Giữ ngực tựa đệm khi kéo.'),
      exercise('reverse-fly','Reverse pec deck','Vai',2,'12–15','1–2 phút','Mở tay có kiểm soát.'),
      exercise('curl-a','Cable curl','Tay trước',2,'10–15','1–2 phút','Giữ khuỷu ổn định.'),
    ]),
    day('legs',2,'Chân','Chọn biên độ kiểm soát được và ghi cùng cách tính tạ qua các buổi.',[
      exercise('leg-press','Leg press','Đùi trước',3,'8–12','2–3 phút','Giữ hông tựa đệm.'),
      exercise('rdl','Dumbbell Romanian deadlift','Đùi sau',2,'8–12','2–3 phút','Đẩy hông về sau, giữ tạ gần chân.'),
      exercise('leg-curl','Seated leg curl','Đùi sau',2,'10–15','1–2 phút','Giữ hông ổn định trên ghế.'),
      exercise('calf','Standing calf raise','Bắp chân',2,'10–15','1–2 phút','Dừng ngắn ở hai đầu biên độ.'),
    ]),
    day('chest-b',3,'Ngực B','Ưu tiên ngực với các bài quen thuộc và tải vừa sức.',[
      exercise('chest-press','Chest press machine','Ngực',3,'8–12','2–3 phút','Đặt tay cầm ngang vùng ngực.'),
      exercise('incline-db','Incline dumbbell press','Ngực',2,'8–12','2–3 phút','Hạ đều hai bên. Có thể đổi sang incline machine press.'),
      exercise('cable-fly','Cable fly','Ngực',2,'12–15','1–2 phút','Giữ độ gập khuỷu ổn định.'),
      exercise('lateral-b','Dumbbell lateral raise','Vai',2,'12–15','1–2 phút','Giữ nhịp nâng và hạ đều.'),
    ]),
    day('back-b',4,'Lưng B','Ưu tiên kéo ngang. Ghi tải và số rep ngay sau set.',[
      exercise('cable-row','Seated cable row','Lưng',3,'8–12','2–3 phút','Giữ thân ổn định qua từng rep.'),
      exercise('pulldown-neutral','Neutral-grip pulldown','Lưng',2,'8–12','2–3 phút','Kéo khuỷu xuống cạnh sườn.'),
      exercise('face-pull','Face pull','Vai',2,'12–15','1–2 phút','Kiểm soát tạ khi trả về.'),
      exercise('curl-b','Dumbbell hammer curl','Tay trước',2,'10–15','1–2 phút','Giữ cổ tay trung tính.'),
    ]),
  ],
});

export const cal = ({p,c,f}) => 4*p + 4*c + 9*f;
export const sumMacros = rows => rows.reduce((a,b) => ({p:a.p+b.p,c:a.c+b.c,f:a.f+b.f}),{p:0,c:0,f:0});
export function calculateMacros(kcal, p, f) {
  const c = (kcal - 4*p - 9*f)/4;
  return c < 0 ? null : {p,c,f};
}
export function dateKey(date = new Date()) {
  return new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
}
export function addDays(key, n) {
  const date = new Date(key+'T12:00:00Z');
  date.setUTCDate(date.getUTCDate()+n);
  return date.toISOString().slice(0,10);
}
export function monday(key) {
  const weekday = new Date(key+'T12:00:00Z').getUTCDay();
  return addDays(key,-(weekday+6)%7);
}
export function weekRows(rows,start) {
  const end = addDays(start,6);
  return rows.filter(row => row.date >= start && row.date <= end);
}
export const tonnage = rows => rows.reduce((sum,row) => sum+row.weight*row.reps,0);
// Older profiles and backup files may still contain these fields.
const withoutRir = ({rir, ...record}) => record;
export function removeLegacyRir(data) {
  return {
    ...data,
    days:data.days.map(day => ({
      ...day,
      note:day.id==='back-b' && day.note==='Ưu tiên kéo ngang. Ghi tải và RIR ngay sau set.'
        ? 'Ưu tiên kéo ngang. Ghi tải và số rep ngay sau set.'
        : day.note,
      exercises:day.exercises.map(withoutRir),
    })),
    workouts:data.workouts.map(withoutRir),
  };
}

export const foodPortionLimit = 3000;
export function foodPortionGrams(entry) {
  if (entry?.grams != null) return entry.grams;
  const value = entry?.amount?.match(/^\s*(\d+(?:[.,]\d+)?)\s*(?:g|gram)\s*$/i)?.[1];
  const grams = Number(value?.replace(',','.'));
  return bounded(grams,0.1,foodPortionLimit) ? grams : null;
}
export function foodMacroForGrams(food, grams) {
  if (!bounded(grams,0.1,foodPortionLimit)) return null;
  const scale = value => Math.round(value*grams)/100;
  return {p:scale(food.protein), c:scale(food.carbs), f:scale(food.fat)};
}

const bounded = (value,min,max) => Number.isFinite(value) && value>=min && value<=max;
const string = (value,max=140) => typeof value==='string' && value.trim().length>0 && value.length<=max;
const dateString = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && addDays(value,0)===value;
const validMacros = x => x && ['p','c','f'].every(key => bounded(x[key],0,3000));
export function validData(data) {
  return data && data.version===1 && GOALS.includes(data.goal) &&
    (data.targets===null || validMacros(data.targets) && cal(data.targets)>0) &&
    Array.isArray(data.days) && data.days.length<=50 && data.days.every(d => d && string(d.id) && string(d.name) &&
      Number.isInteger(d.weekDay) && bounded(d.weekDay,0,6) && typeof d.note==='string' && d.note.length<=500 &&
      Array.isArray(d.exercises) && d.exercises.length<=80 && d.exercises.every(e => e && string(e.id) && string(e.name) &&
        MUSCLES.includes(e.muscle) && Number.isInteger(e.sets) && bounded(e.sets,1,30) && string(e.reps) &&
        string(e.rest) && typeof e.cue==='string' && e.cue.length<=500)) &&
    Array.isArray(data.workouts) && data.workouts.length<=100000 && data.workouts.every(w => w && string(w.id) &&
      dateString(w.date) && string(w.dayId) && string(w.dayName) && string(w.exerciseId) && string(w.name) &&
      MUSCLES.includes(w.muscle) && bounded(w.weight,0,1500) && Number.isInteger(w.reps) && bounded(w.reps,1,300)) &&
    Array.isArray(data.foods) && data.foods.length<=100000 && data.foods.every(f => validMacros(f) && string(f.id) &&
      dateString(f.date) && string(f.name) && Number.isInteger(f.meal) && bounded(f.meal,0,legacyMealNames.length-1) &&
      (f.meal_name==null || f.meal_name==='' || string(f.meal_name,60)) &&
      (f.amount==='' || string(f.amount)) && (f.planned===undefined || typeof f.planned==='boolean') &&
      (f.grams==null || bounded(f.grams,0.1,foodPortionLimit)) &&
      (f.catalog_id==null || (typeof f.catalog_id==='string' && /^\d{5}$/.test(f.catalog_id) && bounded(f.grams,0.1,foodPortionLimit))));
}

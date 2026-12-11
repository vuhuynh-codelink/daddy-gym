import { DAYS, MUSCLES, GOALS, MEALS, cal, sumMacros, calculateMacros, mealShare, dateKey, addDays, monday, weekRows, tonnage, removeLegacyRir, validData } from './model.mjs';
import {
  connectSupabase, loadGymProfiles, loadGymData, saveGymData,
  loadGymThumbnails, saveGymThumbnail, thumbnailSlots, thumbnailTypes, thumbnailLimit,
} from './gym-cloud.mjs?v=pages-prep-1';

const activeProfileKey = 'daddy-gym-shared-profile';
const today = dateKey();
const currentWeek = monday(today);
const $ = selector => document.querySelector(selector);
const view = $('#view');
const dialog = $('#dialog');
const pageSelect = $('#page-select');
const profileSelect = $('#profile-select');
const number = (value, precision=0) => new Intl.NumberFormat('vi-VN',{maximumFractionDigits:precision}).format(value);
const macros = (value,precision=1) => number(value,precision)+' g';
const shortDate = date => date.split('-').reverse().slice(0,2).join('/');
const fullDate = date => date.split('-').reverse().join('/');
const uid = () => crypto.randomUUID();
const escape = value => String(value ?? '').replace(/[&<>"']/g,char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const opts = (items, selected) => items.map(item => {
  const [value,label] = Array.isArray(item) ? item : [item,item];
  return '<option value="'+escape(value)+'"'+(String(value)===String(selected)?' selected':'')+'>'+escape(label)+'</option>';
}).join('');
const icons = {
  plan:'<path d="M6 7v10m-3-8v6m15-8v10m3-8v6M6 12h12"/>',
  log:'<path d="M3 20h18M6 16v-4m6 4V8m6 8V4"/>',
  date:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v5m10-5v5M3 11h18"/>',
  target:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  edit:'<path d="m4 16-1 5 5-1L20 8l-4-4zm10-10 4 4"/>',
  trash:'<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v6m4-6v6"/>',
  close:'<path d="m6 6 12 12M18 6 6 18"/>',
  layers:'<path d="m12 3 9 5-9 5-9-5zm-9 9 9 5 9-5m-18 4 9 5 9-5"/>',
  flame:'<path d="M13 3c2 5-2 6-2 9 2-1 3-3 4-5 3 3 4 5 4 8a7 7 0 1 1-14 0c0-4 4-7 8-12z"/>',
};
const icon = name => '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+icons[name]+'</svg>';
const labels = {home:'Tổng quan',plan:'Lịch tập',log:'Nhật ký tập',food:'Dinh dưỡng',settings:'Cài đặt'};
const iconButton = (type,action,title,id='') => '<button type="button" class="ghost icon-only" data-action="'+action+'" data-id="'+escape(id)+'" aria-label="'+title+'" title="'+title+'">'+icon(type)+'</button>';
const primary = (action,label,id='') => '<button type="button" class="primary" data-action="'+action+'" data-id="'+escape(id)+'">'+icon('plus')+label+'</button>';

let profiles = [];
let activeProfile = null;
let state;
let cloudClient;
let cloudRevision = null;
let cloudLoading = true;
let saving = false;
let thumbnailUrls = {};
let thumbnailStatus = '';
let thumbnailBusy = false;

let selectedDay = null;
let logWeek = currentWeek;
let foodDate = today;
let toastTimer;
function toast(message) {
  $('#toast').textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('#toast').textContent=''; },4200);
}
async function commit(next) {
  if (saving || cloudRevision === null) return false;
  const profile = activeProfile;
  saving = true;
  try {
    if (!validData(next)) {
      toast('Dữ liệu vượt giới hạn hoặc không hợp lệ.');
      return false;
    }
    const revision = await saveGymData(cloudClient,profile.id,cloudRevision,state,next);
    if (activeProfile !== profile) return false;
    cloudRevision = revision;
    state = next;
    return true;
  } catch (error) {
    if (activeProfile !== profile) return false;
    if (error.code === 'PT409') {
      dialog.close();
      await refreshCloud(profile);
      toast('Dữ liệu đã đổi ở thiết bị khác. Hãy mở lại mục vừa chỉnh rồi lưu lại.');
    } else {
      toast('Chưa lưu được lên Supabase. Hãy kiểm tra kết nối rồi thử lại.');
    }
    return false;
  } finally {
    saving = false;
  }
}

async function refreshCloud(profile) {
  cloudLoading = true;
  cloudRevision = null;
  render();
  try {
    const {revision, settings, workouts, foods} = await loadGymData(cloudClient,profile.id);
    if (activeProfile !== profile) return;
    const next = {version:1, goal:GOALS[0], targets:null, days:[], ...settings, workouts, foods};
    if (!revision || !validData(next)) throw new Error('Dữ liệu hồ sơ không hợp lệ.');
    state = removeLegacyRir(next);
    cloudRevision = revision;
  } catch {
    if (activeProfile === profile) toast('Không tải được dữ liệu từ Supabase.');
  } finally {
    if (activeProfile === profile) {
      cloudLoading = false;
      render();
    }
  }
}

function selectProfile(profile) {
  if (activeProfile === profile) return;
  dialog.close();
  activeProfile = profile;
  cloudRevision = null;
  clearThumbnails();
  try {
    localStorage.setItem(activeProfileKey,profile.id);
  } catch { /* Vẫn dùng được hồ sơ khi trình duyệt chặn lưu lựa chọn. */ }
  selectedDay = null;
  logWeek = currentWeek;
  foodDate = today;
  void refreshCloud(profile);
  void refreshThumbnails(profile);
}

function clearThumbnails() {
  for (const url of Object.values(thumbnailUrls)) URL.revokeObjectURL(url);
  thumbnailUrls = {};
  thumbnailStatus = '';
  thumbnailBusy = false;
}

async function refreshThumbnails(user) {
  if (!user || thumbnailBusy) return;
  thumbnailBusy = true;
  thumbnailStatus = 'Đang tải ảnh…';
  if (route() === 'settings') render();
  try {
    const blobs = await loadGymThumbnails(cloudClient,user.id);
    if (activeProfile !== user) return;
    for (const url of Object.values(thumbnailUrls)) URL.revokeObjectURL(url);
    thumbnailUrls = Object.fromEntries(Object.entries(blobs).map(([slot,blob])=>[slot,URL.createObjectURL(blob)]));
    thumbnailStatus = '';
  } catch {
    if (activeProfile === user) thumbnailStatus = 'Không tải được ảnh trên Supabase.';
  } finally {
    if (activeProfile === user) {
      thumbnailBusy = false;
      if (route() === 'home' || route() === 'settings') render();
    }
  }
}

async function editThumbnail(slot,file) {
  const user = activeProfile;
  if (!user || thumbnailBusy || !Object.hasOwn(thumbnailSlots,slot)) return false;
  if (file && (!thumbnailTypes.includes(file.type) || !file.size || file.size > thumbnailLimit)) {
    thumbnailStatus = 'Chọn ảnh JPG, PNG hoặc WebP tối đa 5 MB.';
    render();
    return false;
  }
  let previewUrl;
  let errorMessage = 'Chưa lưu được ảnh. Hãy thử lại.';
  thumbnailBusy = true;
  thumbnailStatus = file ? 'Đang lưu ảnh…' : 'Đang khôi phục ảnh có sẵn…';
  render();
  try {
    if (file) {
      previewUrl = URL.createObjectURL(file);
      const preview = new Image();
      preview.src = previewUrl;
      errorMessage = 'Không đọc được ảnh. Hãy chọn tệp ảnh khác.';
      await preview.decode();
    }
    if (activeProfile !== user) return false;
    errorMessage = file ? 'Chưa lưu được ảnh. Hãy thử lại.' : 'Chưa khôi phục được ảnh có sẵn. Hãy thử lại.';
    await saveGymThumbnail(cloudClient,user.id,slot,file);
    if (activeProfile !== user) return false;
    if (thumbnailUrls[slot]) URL.revokeObjectURL(thumbnailUrls[slot]);
    if (previewUrl) {
      thumbnailUrls[slot] = previewUrl;
      previewUrl = undefined;
    } else {
      delete thumbnailUrls[slot];
    }
    thumbnailStatus = file ? 'Đã lưu ảnh.' : 'Đã khôi phục ảnh có sẵn.';
    toast(thumbnailStatus);
    return true;
  } catch {
    if (activeProfile === user) thumbnailStatus = errorMessage;
    return false;
  } finally {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    if (activeProfile === user) {
      thumbnailBusy = false;
      if (route() === 'home' || route() === 'settings') render();
    }
  }
}

function thumbnailSettings() {
  if (!activeProfile) return '';
  const disabled = thumbnailBusy ? 'disabled' : '';
  const rows = Object.entries(thumbnailSlots).map(([slot,label])=>`
    <div class="stack-line">
      ${thumbnailUrls[slot] ? `<img class="thumbnail-preview" src="${escape(thumbnailUrls[slot])}" alt="Ảnh ${label} đã lưu" width="104" height="62">` : ''}
      <label class="field">Ảnh ${label}<input type="file" data-thumbnail="${slot}" accept="${thumbnailTypes.join(',')}" ${disabled}></label>
      ${thumbnailUrls[slot] ? `<div><button data-action="thumbnail-reset" data-id="${slot}" ${disabled}>Dùng ảnh có sẵn</button></div>` : ''}
    </div>`).join('');
  const retry = thumbnailStatus === 'Không tải được ảnh trên Supabase.'
    ? '<button data-action="thumbnail-reload">Thử tải ảnh lại</button>' : '';
  return `<section class="card">${info('Ảnh Tổng quan','Chọn ảnh để lưu vào hồ sơ đang mở. Hỗ trợ JPG, PNG và WebP tối đa 5 MB.')}
    <p class="small muted" role="status">${escape(thumbnailStatus)}</p>
    ${retry}<div class="stack">${rows}</div></section>`;
}

async function initializeCloud() {
  cloudLoading = true;
  render();
  try {
    cloudClient ||= await connectSupabase();
    profiles = await loadGymProfiles(cloudClient);
    if (!profiles.length) throw new Error('Chưa có hồ sơ dùng chung.');
    let savedId;
    try {
      savedId = localStorage.getItem(activeProfileKey);
    } catch { /* Vẫn dùng được hồ sơ mặc định. */ }
    selectProfile(profiles.find(profile=>profile.id === savedId) || profiles.find(profile=>profile.name === 'Vũ') || profiles[0]);
  } catch {
    cloudLoading = false;
    render();
  }
}

const todayWork = () => state.days.find(day => day.weekDay===Math.round((Date.parse(today)-Date.parse(currentWeek))/86400000));
const sortedDays = () => [...state.days].sort((a,b) => a.weekDay-b.weekDay);
const loggedDay = date => state.foods.filter(entry => entry.date===date && !entry.planned);
const info = (title,body,action='') => '<div class="section-head"><div><h2>'+title+'</h2>'+(body?'<p class="small muted">'+body+'</p>':'')+'</div>'+action+'</div>';
const page = (title,body,action='') => '<div class="page-head"><div><h1>'+title+'</h1><p>'+body+'</p></div>'+action+'</div>';
const empty = copy => '<div class="empty">'+copy+'</div>';

function chart(rows, start) {
  const loads = Array.from({length:7},(_,i) => tonnage(rows.filter(row => row.date===addDays(start,i))));
  const max = Math.max(3000,Math.ceil(Math.max(...loads)/3000)*3000);
  return `<div class="chart" role="img" aria-label="Khối lượng theo ngày, ${loads.map((v,i)=>DAYS[i]+' '+number(v,2)+' kg').join(', ')}">
    <div class="axis" aria-hidden="true">${[max,max*2/3,max/3,0].map(v=>'<span>'+number(v)+'</span>').join('')}</div>
    <div class="plot" aria-hidden="true">${loads.map((v,i)=>`<div class="column" title="${DAYS[i]} · ${number(v,2)} kg"><div class="bar ${v?'':'zero'}" style="--height:${v/max*100}%"></div></div>`).join('')}</div>
    <div class="xaxis" aria-hidden="true">${['T2','T3','T4','T5','T6','T7','CN'].map(day=>'<span>'+day+'</span>').join('')}</div>
  </div>`;
}
const macroMeta = [['p','Protein','var(--gold)'],['c','Carb','var(--blue)'],['f','Fat','var(--pink)']];
function macroCard(eaten, target) {
  return `<div class="row between"><div class="big num">${number(cal(eaten),1)} <small>kcal</small></div><span class="small muted">${target?'Mục tiêu '+number(cal(target),1)+' kcal':'Chưa đặt mục tiêu'}</span></div>
    ${macroMeta.map(([id,label,color])=>`<div class="macro-item" style="--accent:${color}"><div class="row between small"><span class="sector"><i class="dot"></i>${label}</span><span class="num">${macros(eaten[id])}${target?' / '+macros(target[id]):''}</span></div><progress value="${target && target[id]>0?Math.min(eaten[id]/target[id],1):0}" max="1" aria-label="${label}"></progress></div>`).join('')}`;
}
function stat(name,value,unit,note,type) {
  return `<article class="card stat"><div class="row"><span class="tile-icon">${icon(type)}</span><span class="small muted">${name}</span></div><strong class="num">${value} <span>${unit}</span></strong><small class="description">${note}</small></article>`;
}
const heroImages = {
  chest:['hero-chest-pec-deck.webp','hero-chest-incline-press.webp'],
  back:['hero-back-gym.webp','hero-back-seated-row.webp?v=3a573ba0'],
  legs:['hero-legs-hack-squat.webp'],
};
const heroGroups = new Map([
  ['Ngực','chest'],['Lưng','back'],['Đùi trước','legs'],['Đùi sau','legs'],['Mông','legs'],['Bắp chân','legs'],
]);
const heroNames = {
  'ngực':'chest',chest:'chest','lưng':'back',back:'back','chân':'legs',leg:'legs',legs:'legs',
};

function workoutHeroImage(session) {
  if (!session) return thumbnailUrls.default || 'hero.webp';
  const nameMatch = session.name.toLocaleLowerCase('vi').match(/\b(ngực|chest|lưng|back|chân|legs?)\b/u);
  let group = nameMatch ? heroNames[nameMatch[0]] : null;
  if (!group) {
    const totals = new Map();
    for (const exercise of session.exercises) {
      const exerciseGroup = heroGroups.get(exercise.muscle);
      if (exerciseGroup) totals.set(exerciseGroup,(totals.get(exerciseGroup) ?? 0)+exercise.sets);
    }
    group = [...totals].sort((a,b) => b[1]-a[1])[0]?.[0];
  }
  const images = heroImages[group];
  if (!images) return thumbnailUrls.default || 'hero.webp';
  if (thumbnailUrls[group]) return thumbnailUrls[group];
  // Mix the calendar day into a repeatable choice across renders and reloads.
  const dayIndex = Date.parse(today)/86400000;
  const fraction = (Math.imul(dayIndex,0x9e3779b1) >>> 0)/2**32;
  return images[Math.floor(fraction*images.length)];
}

function home() {
  const rows = weekRows(state.workouts,currentWeek);
  const session = todayWork();
  const heroImage = workoutHeroImage(session);
  const upcoming = session || sortedDays().find(day=>addDays(currentWeek,day.weekDay)>today) || sortedDays()[0];
  const sessions = new Set(rows.map(row=>row.date+'|'+row.dayId)).size;
  const eaten = sumMacros(loggedDay(today));
  const exerciseRows = upcoming?.exercises.slice(0,4).map(e=>`<div class="work-row"><div><h3>${escape(e.name)}</h3><small>${e.muscle}</small></div><span class="tag">${e.sets} × ${escape(e.reps)}</span></div>`).join('');
  return `
    <div class="page-head home-head">
      <div class="home-greeting">
        <img class="home-logo" src="daddy-gym-logo.webp" alt="Daddy Gym" width="256" height="256">
        <div>
          <h1>Chào ${escape(activeProfile.name)}!</h1>
          <p>Theo dõi buổi tập, volume và dinh dưỡng của bạn.</p>
        </div>
      </div>
      <span class="tag">${state.goal}</span>
    </div>
    <section class="hero" aria-label="Lịch tập hôm nay">
      <img class="hero-image" src="${escape(heroImage)}" alt="" fetchpriority="high">
      <div class="hero-inner">
      <div class="eyebrow">Lịch tập hôm nay</div>
      <h2>${session?escape(session.name):upcoming?'Ngày nghỉ':'Chưa có lịch tập'}</h2>
      <p>${session?session.exercises.length+' bài tập · '+session.exercises.reduce((n,e)=>n+e.sets,0)+' set theo kế hoạch':upcoming?'Buổi tiếp theo · '+escape(upcoming.name):'Thêm một buổi để bắt đầu lên lịch.'}</p>
      <button class="primary" data-action="open-day" data-id="${escape((session || upcoming)?.id || '')}">${icon('plan')}${session?'Xem buổi tập':'Xem lịch tập'}</button>
    </div></section>
    <div class="stats">
      ${stat('Buổi đã tập',sessions,'buổi','Tuần này · '+state.days.length+' buổi theo plan','date')}
      ${stat('Set làm việc',rows.length,'set','Đã ghi trong tuần','layers')}
      ${stat('Tổng volume',number(tonnage(rows),2),'kg','Tạ × reps · tuần này','log')}
      ${stat('Năng lượng hôm nay',number(cal(eaten),1),'kcal',state.targets?'Mục tiêu '+number(cal(state.targets),1)+' kcal':'Chưa đặt mục tiêu','flame')}
    </div>
    <div class="grid"><div class="stack">
      <section class="card">${info('Volume trong tuần','Tổng khối lượng mỗi ngày (kg) · '+shortDate(currentWeek)+' – '+shortDate(addDays(currentWeek,6)),'<a class="text-link" href="#log">Xem nhật ký</a>')}${chart(rows,currentWeek)}</section>
      <section class="card">${info(upcoming?escape(upcoming.name):'Lịch tập','Bài tập theo kế hoạch','<a class="text-link" href="#plan">Xem lịch tập</a>')}${exerciseRows||empty('Buổi tập chưa có bài.')}</section>
    </div>
      <section class="card macro-card">${info('Macro hôm nay','Protein, carb và fat đã ghi','<a class="text-link" href="#food">Dinh dưỡng</a>')}${macroCard(eaten,state.targets)}${state.targets?'':'<a class="button ghost" href="#food">'+icon('target')+'Đặt mục tiêu macro</a>'}</section>
    </div>`;
}

function plan() {
  const days = sortedDays();
  const session = days.find(day=>day.id===selectedDay) || todayWork() || days[0];
  const controls = days.map(day=>`<button data-action="select-day" data-id="${escape(day.id)}" aria-pressed="${day.id===session?.id}">${DAYS[day.weekDay]} · ${escape(day.name)}</button>`).join('');
  const exercises = session?.exercises.map(e=>`<div class="work-row"><div><h3>${escape(e.name)}</h3><small>${e.muscle} · ${e.sets} × ${escape(e.reps)} · nghỉ ${escape(e.rest)}</small>${e.cue?'<p class="small muted">'+escape(e.cue)+'</p>':''}</div><div class="row">${iconButton('edit','edit-exercise','Sửa bài tập',e.id)}${iconButton('plus','new-set','Ghi set '+escape(e.name),e.id)}</div></div>`).join('');
  return page('Lịch tập','Sắp xếp các buổi tập và ghi từng set làm việc.',primary('new-day','Thêm buổi'))+`
    <div class="chips">${controls}</div>
    <div class="grid"><section class="card">
      ${session?info(escape(session.name),DAYS[session.weekDay],iconButton('edit','edit-day','Sửa buổi tập',session.id))+ (session.note?'<p class="muted small">'+escape(session.note)+'</p><br>':'')+(exercises||empty('Thêm bài tập cho buổi này.'))+'<div class="row" style="margin-top:14px">'+primary('new-exercise','Thêm bài')+'</div>':empty('Chưa có buổi tập.')}
    </section><section class="card">
      ${info('Điều chỉnh buổi tập','Áp dụng với các bài bạn đã quen.')}
      <div class="stack-line small muted"><p>Nếu tạ hôm nay nặng hơn thường lệ hoặc khó giữ kỹ thuật, giảm tải hoặc bớt một set.</p><p>Khi chạm đầu trên của khoảng rep ở mọi set trong hai buổi tương đương, vẫn giữ kỹ thuật và hồi phục tốt, có thể thử mức tăng nhỏ nhất.</p><p>Bỏ bài gây đau mới, đau nhói hoặc đau tăng khi tập.</p></div>
    </section></div>`;
}
function journal() {
  const rows = weekRows(state.workouts,logWeek);
  const ordered = [...rows].reverse().sort((a,b)=>b.date.localeCompare(a.date));
  const sessions = new Set(rows.map(row=>row.date+'|'+row.dayId)).size;
  const records = ordered.length?`<div class="scroll"><table><thead><tr><th>Ngày</th><th>Bài tập</th><th>Kg</th><th>Rep</th><th>Volume</th><th>Thao tác</th></tr></thead><tbody>${ordered.map(row=>`<tr><td>${shortDate(row.date)}</td><td>${escape(row.name)}<br><small>${escape(row.dayName)} · ${row.muscle}</small></td><td>${number(row.weight,2)}</td><td>${row.reps}</td><td>${number(row.weight*row.reps,2)} kg</td><td>${iconButton('edit','edit-set','Sửa set',row.id)}</td></tr>`).join('')}</tbody></table></div>`:empty('Tuần này chưa có set nào được ghi.');
  return page('Nhật ký tập','Theo dõi số set làm việc và khối lượng tạ qua từng tuần.',primary('new-set','Ghi set'))+`
    <div class="row between" style="margin-bottom:14px"><div class="row"><button data-action="week-back">Tuần trước</button><button data-action="week-next" ${logWeek>=currentWeek?'disabled':''}>Tuần sau</button></div><strong>${fullDate(logWeek)} – ${fullDate(addDays(logWeek,6))}</strong></div>
    <div class="stack">
      <section class="card">${info('Volume theo ngày',number(tonnage(rows),2)+' kg · '+rows.length+' set · '+sessions+' buổi')}${chart(rows,logWeek)}</section>
      <section class="card">${info('Các set đã ghi','Mỗi dòng là một set làm việc.')}${records}</section>
    </div>`;
}

function food() {
  const rows = state.foods.filter(entry=>entry.date===foodDate);
  const meals = MEALS.map((meal,i) => {
    const entries = rows.filter(food=>food.meal===i);
    const planned = entries.filter(entry=>entry.planned);
    const target = state.targets ? mealShare(state.targets,i) : null;
    const plannedMacros = sumMacros(planned);
    const plannedSummary = planned.length ? `<p class="small muted" style="margin:.5rem 0"><b>Đã lên món</b> · ${number(cal(plannedMacros),1)} kcal · P ${macros(plannedMacros.p)} · C ${macros(plannedMacros.c)} · F ${macros(plannedMacros.f)}</p>` : '';
    return `<section class="card"><div class="row between meal-head"><div><h2>${meal.name}</h2><small>${target?('Khoảng '+number(cal(target),1)+' kcal mục tiêu'):'Gợi ý bữa ăn'}</small></div>${iconButton('plus','new-food','Thêm món vào '+meal.name,String(i))}</div>
      <p class="small muted">${meal.suggestion}</p>
      ${target?`<p class="small" style="margin:.5rem 0"><b>Mục tiêu bữa</b> · P ${macros(target.p)} · C ${macros(target.c)} · F ${macros(target.f)}</p>`:''}
      ${plannedSummary}
      ${entries.map(item=>`<div class="food-row"><div><h3>${escape(item.name)}</h3><small>${item.planned?'Dự kiến · ':''}${item.amount?escape(item.amount)+' · ':''}${number(cal(item),1)} kcal · P ${macros(item.p)} · C ${macros(item.c)} · F ${macros(item.f)}</small></div><div class="row">${item.planned?'<button type="button" data-action="food-eaten" data-id="'+escape(item.id)+'">Đánh dấu đã ăn</button>':''}${iconButton('edit','edit-food','Sửa món ăn',item.id)}</div></div>`).join('')}
    </section>`;
  }).join('');
  return page('Dinh dưỡng','Lên mục tiêu theo ngày và theo dõi macro thực tế.',primary('new-food','Thêm món'))+`
    <div class="row between" style="margin-bottom:14px"><label class="row small">Ngày <input class="date-control" id="food-date" type="date" value="${foodDate}" required></label><button data-action="targets">${icon('target')}${state.targets?'Sửa mục tiêu macro':'Đặt mục tiêu macro'}</button></div>
    <div class="grid"><div class="stack">${meals}</div><div class="stack">
      <section class="card macro-card">${info('Macro trong ngày','Lượng đã ghi và mục tiêu của '+escape(activeProfile.name))}${macroCard(sumMacros(loggedDay(foodDate)),state.targets)}</section>
      <section class="card">${info('Lập kế hoạch theo nhu cầu','P = protein · C = carb · F = fat')}<p class="small muted">Nhập mục tiêu kcal, protein và fat để tính lượng carb còn lại. Kế hoạch chia mục tiêu ngày thành bốn bữa. Chọn Dự kiến để lên món trước. Khi ăn xong, đánh dấu Đã ăn để cộng vào nhật ký thực tế.</p></section>
    </div></div>`;
}
function settings() {
  return page('Cài đặt','Quản lý ảnh, mục tiêu và dữ liệu của '+escape(activeProfile.name)+'.')+`
    <div class="grid">${thumbnailSettings()}<section class="card">${info('Mục tiêu tập luyện','Mục tiêu hiển thị trên trang Tổng quan.')}
      <label class="field">Mục tiêu<select id="goal" class="goal-select">${opts(GOALS,state.goal)}</select></label>
      <div class="row" style="margin-top:14px"><button data-action="targets">${icon('target')}Mục tiêu macro</button></div>
    </section><section class="card">${info('Sao lưu và khôi phục','Khôi phục bản sao lưu sẽ thay dữ liệu của '+escape(activeProfile.name)+'.')}
      <div class="row"><button data-action="export">Tải bản sao lưu</button><button data-action="import">Khôi phục bản sao lưu</button><input id="import-file" type="file" accept=".json,application/json" hidden></div>
    </section></div>`;
}
const pages = {home,plan,log:journal,food,settings};
const route = () => Object.hasOwn(pages,location.hash.slice(1))?location.hash.slice(1):'home';
function render() {
  const pageId = route();
  pageSelect.value = pageId;
  profileSelect.innerHTML = opts(profiles.map(({id,name})=>[id,name]),activeProfile?.id);
  profileSelect.disabled = !profiles.length;
  $('#today').innerHTML = icon('date')+new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',weekday:'long',day:'numeric',month:'numeric',year:'numeric'}).format(new Date());
  if (cloudRevision === null) {
    view.innerHTML = '<section class="card" aria-live="polite">'+
      (cloudLoading ? '<p>Đang tải dữ liệu Supabase…</p>' :
        '<p>Không tải được dữ liệu từ Supabase.</p><div class="form-actions"><button data-action="cloud-reload">Thử lại</button></div>')+
      '</section>';
    return;
  }
  view.innerHTML = pages[pageId]();
}

const textInput = (name,label,value='',max=140,required=true) => `<label>${label}<input name="${name}" maxlength="${max}" value="${escape(value)}" ${required?'required':''}></label>`;
const numeric = (name,label,value,min,max,step='1',required=true) => `<label>${label}<input name="${name}" type="number" inputmode="${step==='1'?'numeric':'decimal'}" min="${min}" max="${max}" step="${step}" value="${escape(value)}" ${required?'required':''}></label>`;
const area = (name,label,value='') => `<label class="wide">${label}<textarea name="${name}" rows="2" maxlength="500">${escape(value)}</textarea></label>`;
const select = (name,label,choices,value) => `<label>${label}<select name="${name}">${opts(choices,value)}</select></label>`;
const dateInput = (value, limit='') => `<label>Ngày<input name="date" type="date" required ${limit?'max="'+limit+'"':''} value="${escape(value)}"></label>`;
function showDialog(title,body,handler,{remove,extra='',save='Lưu',cancel='Đóng'}={}) {
  if (dialog.open) dialog.close();
  dialog.innerHTML = `<div class="section-head"><h2 id="dialog-title">${title}</h2>${iconButton('close','close','Đóng')}</div>
    <form><div class="form-grid">${body}</div><p class="error" role="alert" hidden></p>
    <div class="form-actions">${remove?'<button type="button" class="danger ghost" data-action="remove">'+icon('trash')+'Xóa</button>':''}<button type="button" class="ghost" data-action="close">${cancel}</button>${extra}<button class="primary" type="submit">${save}</button></div></form>`;
  const form = dialog.querySelector('form');
  const showError = message => {
    const error = form.querySelector('.error');
    error.hidden = false;
    error.textContent = message;
  };
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const values = new FormData(form);
    for (const [name,value] of values) values.set(name,value.trim());
    if ([...form.querySelectorAll('input[required]')].some(input=>!values.get(input.name))) {
      showError('Điền đầy đủ thông tin bắt buộc.');
      return;
    }
    const submitButton = event.submitter;
    const buttons = dialog.querySelectorAll('button');
    buttons.forEach(button=>{button.disabled = true;});
    form.querySelector('.error').hidden = true;
    try {
      const result = await handler(values,submitButton);
      if (!dialog.contains(form)) return;
      if (typeof result==='string') showError(result);
      if (result===true) {dialog.close();render();}
    } finally {
      buttons.forEach(button=>{button.disabled = false;});
    }
  });
  dialog.querySelector('[data-action=remove]')?.addEventListener('click',remove);
  dialog.showModal();
  return form;
}
function confirmRemove(text,callback) {
  showDialog('Xác nhận xóa','<p class="wide">'+text+'</p>',()=>callback(),{save:'Xóa',cancel:'Hủy'});
}
const focusedDay = () => state.days.find(day=>day.id===selectedDay) || todayWork() || sortedDays()[0];
const replaceById = (list,entry,old) => old?list.map(row=>row.id===entry.id?entry:row):[...list,entry];
function editDay(id) {
  const old = state.days.find(day=>day.id===id);
  showDialog(old?'Sửa buổi tập':'Thêm buổi tập',textInput('name','Tên buổi',old?.name)+select('weekDay','Ngày trong tuần',DAYS.map((d,i)=>[i,d]),old?.weekDay??0)+area('note','Ghi chú',old?.note),async values=>{
    const entry = {id:old?.id||uid(),name:values.get('name'),weekDay:Number(values.get('weekDay')),note:values.get('note'),exercises:old?.exercises||[]};
    if (!await commit({...state,days:replaceById(state.days,entry,old)})) return false;
    selectedDay = entry.id;
    toast('Đã lưu buổi tập.');
    return true;
  },{remove:old?()=>confirmRemove('Xóa buổi này khỏi lịch tập? Các set đã ghi vẫn xem được trong nhật ký.',async ()=>{
    if (!await commit({...state,days:state.days.filter(day=>day.id!==id)})) return false;
    selectedDay = null;
    toast('Đã xóa buổi tập.');
    return true;
  }):null});
}
function editExercise(id) {
  const day = focusedDay();
  if (!day) return;
  const old = day.exercises.find(e=>e.id===id);
  const update = exercises => commit({...state,days:state.days.map(item=>item.id===day.id?{...item,exercises}:item)});
  showDialog(old?'Sửa bài tập':'Thêm bài tập',textInput('name','Tên bài',old?.name)+select('muscle','Nhóm cơ chính',MUSCLES,old?.muscle)+
    numeric('sets','Số set',old?.sets??3,1,30)+textInput('reps','Khoảng rep',old?.reps??'8–12',140)+
    textInput('rest','Nghỉ giữa set',old?.rest??'2 phút',140)+area('cue','Kỹ thuật hoặc bài thay thế',old?.cue),async values=>{
    const entry = Object.fromEntries(values);
    entry.id = old?.id||uid();
    entry.sets = Number(entry.sets);
    if (!await update(replaceById(day.exercises,entry,old))) return false;
    toast('Đã lưu bài tập.');
    return true;
  },{remove:old?()=>confirmRemove('Xóa bài này khỏi lịch tập? Các set đã ghi vẫn xem được trong nhật ký.',async ()=>{
    if (!await update(day.exercises.filter(e=>e.id!==id))) return false;
    toast('Đã xóa bài tập.');
    return true;
  }):null});
}
function editSet(id,exerciseId) {
  const old = state.workouts.find(row=>row.id===id);
  const days = sortedDays().filter(d=>d.exercises.length);
  const startDay = days.find(d=>d.id===focusedDay()?.id) || days[0];
  if (!old && !startDay) {
    toast('Hãy thêm ít nhất một bài trong Lịch tập.');
    return;
  }
  const chosen = startDay?.exercises.find(e=>e.id===exerciseId) || startDay?.exercises[0];
  const recent = chosen && [...state.workouts].reverse().find(row=>row.exerciseId===chosen.id && row.dayId===startDay.id);
  const sessionFields = old?`<p class="wide muted">${escape(old.dayName)} · ${escape(old.name)}</p>`:
    select('dayId','Buổi tập',days.map(d=>[d.id,d.name]),startDay.id)+select('exerciseId','Bài tập',startDay.exercises.map(e=>[e.id,e.name]),chosen?.id);
  const oldWeekDate = addDays(logWeek,6);
  const defaultDate = route()==='log' && oldWeekDate<today ? oldWeekDate : today;
  const form = showDialog(old?'Sửa set':'Ghi set làm việc',sessionFields+dateInput(old?.date??defaultDate,today)+
    numeric('weight','Tạ ngoài (kg)',old?.weight??recent?.weight??'',0,1500,'0.01')+numeric('reps','Rep',old?.reps??recent?.reps??'',1,300), async (values,submitter)=>{
    const selected = days.find(d=>d.id===values.get('dayId'));
    const exercise = selected?.exercises.find(e=>e.id===values.get('exerciseId'));
    if (!old && !exercise) return 'Chọn một bài tập.';
    const date = values.get('date');
    const entry = {id:old?.id||uid(),date,dayId:old?.dayId??selected.id,dayName:old?.dayName??selected.name,exerciseId:old?.exerciseId??exercise.id,
      name:old?.name??exercise.name,muscle:old?.muscle??exercise.muscle,weight:Number(values.get('weight')),reps:Number(values.get('reps'))};
    if (!await commit({...state,workouts:replaceById(state.workouts,entry,old)})) return false;
    logWeek = monday(date);
    toast('Đã ghi set · '+number(entry.weight*entry.reps,2)+' kg volume.');
    if (submitter?.value==='more') {render();return false;}
    return true;
  },{extra:old?'':'<button type="submit" class="ghost" value="more">Lưu và thêm set</button>',remove:old?()=>confirmRemove('Xóa set đã ghi khỏi nhật ký?',async ()=>{
    if (!await commit({...state,workouts:state.workouts.filter(row=>row.id!==id)})) return false;
    toast('Đã xóa set.');
    return true;
  }):null});
  if (old) return;
  function fillLast() {
    const row = [...state.workouts].reverse().find(item=>item.exerciseId===form.elements.exerciseId.value && item.dayId===form.elements.dayId.value);
    form.elements.weight.value = row?.weight ?? '';
    form.elements.reps.value = row?.reps ?? '';
  }
  form.elements.dayId.addEventListener('change',()=>{
    const day = days.find(d=>d.id===form.elements.dayId.value);
    form.elements.exerciseId.innerHTML = opts(day.exercises.map(e=>[e.id,e.name]),day.exercises[0].id);
    fillLast();
  });
  form.elements.exerciseId.addEventListener('change',fillLast);
}
function editTargets() {
  const target = state.targets;
  const form = showDialog('Mục tiêu macro',
    '<p class="wide muted small">Nhập mức kcal/ngày của bạn. Carb được tính từ phần năng lượng còn lại sau protein và fat.</p>'+
    numeric('kcal','Năng lượng (kcal/ngày)',target?Math.round(cal(target)*100)/100:'',1,20000,'0.01')+
    numeric('p','Protein (g)',target?.p??'',0,3000,'0.1')+numeric('f','Fat (g)',target?.f??'',0,3000,'0.1')+
    '<p id="computed" class="notice" aria-live="polite">Carb · —</p>',
    async values=>{
      const next = calculateMacros(Number(values.get('kcal')),Number(values.get('p')),Number(values.get('f')));
      if (!next) return 'Protein và fat vượt mục tiêu năng lượng. Hãy chỉnh lại các số đã nhập.';
      if (next.c>3000) return 'Kiểm tra đơn vị. Lượng carb tính được vượt giới hạn nhập.';
      if (!await commit({...state,targets:next})) return false;
      toast('Đã lưu mục tiêu macro.');
      return true;
    });
  function updateCarbs() {
    const controls = ['kcal','p','f'].map(name=>form.elements[name]);
    const next = controls.every(input=>input.value!=='')?calculateMacros(...controls.map(input=>input.valueAsNumber)):null;
    form.querySelector('#computed').textContent = next?'Carb · '+macros(next.c,2):'Carb · —';
  }
  form.addEventListener('input',updateCarbs);
  updateCarbs();
}
function editFood(id,meal) {
  const old = state.foods.find(item=>item.id===id);
  showDialog(old?'Sửa món ăn':'Thêm món ăn',
    textInput('name','Tên món',old?.name)+textInput('amount','Khẩu phần (tùy chọn)',old?.amount,140,false)+dateInput(old?.date??foodDate)+
    select('meal','Bữa',MEALS.map((item,i)=>[i,item.name]),old?.meal??meal??0)+
    select('planned','Trạng thái',[['0','Đã ăn'],['1','Dự kiến']],old?(old.planned?'1':'0'):(foodDate>today?'1':'0'))+
    numeric('p','Protein (g)',old?.p??'',0,3000,'0.1')+numeric('c','Carb (g)',old?.c??'',0,3000,'0.1')+
    numeric('f','Fat (g)',old?.f??'',0,3000,'0.1')+
    '<p class="wide small muted">Nhập gram macro của toàn bộ khẩu phần. Năng lượng được cộng theo 4 kcal/g protein, 4 kcal/g carb và 9 kcal/g fat.</p>',
    async values=>{
      const entry = Object.fromEntries(values);
      entry.id = old?.id||uid();
      entry.planned = entry.planned==='1';
      for (const field of ['p','c','f','meal']) entry[field]=Number(entry[field]);
      if (!await commit({...state,foods:replaceById(state.foods,entry,old)})) return false;
      foodDate = entry.date;
      toast('Đã lưu món ăn.');
      return true;
    },{remove:old?()=>confirmRemove('Xóa món này khỏi nhật ký dinh dưỡng?',async ()=>{
      if (!await commit({...state,foods:state.foods.filter(item=>item.id!==id)})) return false;
      toast('Đã xóa món ăn.');
      return true;
    }):null});
}
function downloadBackup() {
  const file = new Blob([JSON.stringify(state,null,2)],{type:'application/json'});
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href=url;
  link.download='daddy-gym-'+activeProfile.name+'-'+today+'.json';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
async function loadBackup(file) {
  if (!file) return;
  const profile = activeProfile;
  let data;
  try {
    if (file.size>10*1024*1024) throw new Error();
    data = JSON.parse(await file.text());
    if (!validData(data)) throw new Error();
    data = removeLegacyRir(data);
  } catch {
    toast('Tệp sao lưu không hợp lệ hoặc quá lớn.');
    return;
  }
  if (activeProfile !== profile) return;
  showDialog('Khôi phục dữ liệu',`<p class="wide">Thay dữ liệu của ${escape(profile.name)} bằng bản sao lưu gồm ${data.days.length} buổi trong lịch, ${data.workouts.length} set và ${data.foods.length} món ăn?</p>`,async ()=>{
    if (!await commit(data)) return false;
    selectedDay = null;
    logWeek = currentWeek;
    foodDate = today;
    toast('Đã khôi phục bản sao lưu.');
    return true;
  },{save:'Khôi phục',cancel:'Hủy'});
}
const actions = {
  'open-day':id=>{selectedDay=id; if(route()==='plan') render(); else location.hash='plan';},
  'select-day':id=>{selectedDay=id;render();view.querySelector('[aria-pressed=true]')?.focus();},
  'new-day':()=>editDay(),
  'edit-day':editDay,
  'new-exercise':()=>editExercise(),
  'edit-exercise':editExercise,
  'new-set':id=>editSet(null,id),
  'edit-set':id=>editSet(id),
  'week-back':()=>{logWeek=addDays(logWeek,-7);render();},
  'week-next':()=>{if(logWeek<currentWeek){logWeek=addDays(logWeek,7);render();}},
  'new-food':id=>editFood(null,id===''?undefined:Number(id)),
  'edit-food':editFood,
  'food-eaten':async id=>{
    const foods=state.foods.map(entry=>entry.id===id?{...entry,planned:false}:entry);
    if(await commit({...state,foods})){render();toast('Đã ghi vào nhật ký ăn.');}
  },
  'cloud-reload':()=>activeProfile ? refreshCloud(activeProfile) : initializeCloud(),
  'thumbnail-reload':()=>refreshThumbnails(activeProfile),
  'thumbnail-reset':slot=>{
    if (!thumbnailBusy && Object.hasOwn(thumbnailUrls,slot)) {
      confirmRemove('Dùng lại ảnh có sẵn cho mục '+thumbnailSlots[slot]+'?',()=>editThumbnail(slot,null));
    }
  },
  targets:editTargets,
  export:downloadBackup,
  import:()=>$('#import-file').click(),
  close:()=>dialog.close(),
};
document.addEventListener('click',event=>{
  const button = event.target.closest('button');
  if (!button || saving) return;
  const {action,id=''} = button.dataset;
  if (action && Object.hasOwn(actions,action)) actions[action](id);
});
dialog.addEventListener('cancel',event=>{if (saving) event.preventDefault();});
document.addEventListener('change',async event=>{
  const input = event.target;
  if (input === profileSelect) {
    if (saving) {
      input.value = activeProfile.id;
      return;
    }
    const profile = profiles.find(item=>item.id === input.value);
    if (profile) selectProfile(profile);
    return;
  }
  if (input.id==='food-date' && input.value) {foodDate=input.value;render();$('#food-date').focus();}
  if (input.id==='goal') {
    input.disabled = true;
    if (await commit({...state,goal:input.value})) toast('Đã lưu mục tiêu.');
    else input.value=state.goal;
    input.disabled = false;
  }
  if (input.dataset.thumbnail && input.files?.[0]) {
    void editThumbnail(input.dataset.thumbnail,input.files[0]);
  }
  if (input.id==='import-file') {loadBackup(input.files[0]);input.value='';}
});
window.addEventListener('hashchange',()=>{render(); window.scrollTo(0,0);});
pageSelect.innerHTML = opts(Object.entries(labels));
pageSelect.addEventListener('change', () => {location.hash = pageSelect.value;});
render();
void initializeCloud();

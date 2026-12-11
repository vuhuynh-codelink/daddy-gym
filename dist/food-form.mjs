import {foodMacroForGrams, foodPortionGrams, foodPortionLimit} from './model.mjs?v=custom-meals-1';

const normalize = value => value.toLowerCase().normalize('NFD')
  .replace(/\p{Mark}/gu,'').replaceAll('đ','d').replace(/[^a-z0-9]+/g,' ').trim();

function searchFoods(catalog, query) {
  const term = normalize(query);
  if (!term) return [];
  const words = term.split(' ');
  const matches = catalog.filter(item=>words.every(word=>item.searchText.includes(word)));
  return [...matches.filter(item=>item.searchName.startsWith(term)),
    ...matches.filter(item=>!item.searchName.startsWith(term))].slice(0,9);
}

export function attachFoodForm(form, old, loadCatalog) {
  const name = form.elements.name;
  const grams = form.elements.grams;
  const macros = ['p','c','f'];
  const list = form.querySelector('#food-options');
  const status = form.querySelector('#food-catalog-status');
  const manual = form.querySelector('#food-manual');
  const legacyAmount = old?.amount && foodPortionGrams(old) === null ? old.amount : '';
  let catalog = [];
  let results = [];
  let highlighted = -1;
  let selectedId = old?.catalog_id ?? null;
  let selected = null;
  let gramsChanged = false;
  let catalogStatus = 'Đang tải danh mục thực phẩm…';

  function closeList() {
    list.hidden = true;
    name.setAttribute('aria-expanded','false');
    name.removeAttribute('aria-activedescendant');
    highlighted = -1;
  }

  function setHighlighted(index) {
    highlighted = index;
    list.querySelectorAll('[role="option"]').forEach((option,i)=>{
      option.setAttribute('aria-selected',String(i === index));
    });
    const current = list.children[index];
    name.setAttribute('aria-activedescendant',current.id);
    current.scrollIntoView({block:'nearest'});
  }

  function updateMode() {
    grams.required = selectedId !== null;
    macros.forEach(key=>{form.elements[key].readOnly = selectedId !== null;});
    manual.hidden = selectedId === null;
    if (selected) {
      const format = value => new Intl.NumberFormat('vi-VN',{maximumFractionDigits:3}).format(value);
      status.textContent = 'USDA mỗi 100 g · Protein '+format(selected.protein)+' g · Carb '+format(selected.carbs)+' g · Fat '+format(selected.fat)+' g';
    } else {
      status.textContent = catalogStatus || (legacyAmount ? 'Khẩu phần đã lưu trước đây: '+legacyAmount : '');
    }
  }

  function updateMacros() {
    if (!selected) return;
    const amount = grams.valueAsNumber;
    const calculated = foodMacroForGrams(selected,amount);
    for (const key of macros) form.elements[key].value = calculated ? calculated[key] : '';
  }

  function showResults() {
    if (selectedId !== null) return;
    results = searchFoods(catalog,name.value);
    list.replaceChildren(...results.map((food,i)=>{
      const option = document.createElement('li');
      option.id = 'food-option-'+i;
      option.setAttribute('role','option');
      option.setAttribute('aria-selected','false');
      option.textContent = food.name;
      option.addEventListener('pointerdown',event=>event.preventDefault());
      option.addEventListener('click',()=>choose(food));
      return option;
    }));
    closeList();
    if (results.length) {
      list.hidden = false;
      name.setAttribute('aria-expanded','true');
    }
  }

  function choose(food) {
    selected = food;
    selectedId = food.id;
    name.value = food.name;
    grams.value = 100;
    gramsChanged = true;
    closeList();
    updateMode();
    updateMacros();
    grams.focus();
  }

  name.addEventListener('input',()=>{
    if (selectedId !== null) {
      selected = null;
      selectedId = null;
      macros.forEach(key=>{form.elements[key].value = '';});
      updateMode();
    }
    showResults();
  });
  name.addEventListener('focus',showResults);
  name.addEventListener('blur',closeList);
  name.addEventListener('keydown',event=>{
    if (event.key === 'Escape' && !list.hidden) {
      event.preventDefault();
      closeList();
      return;
    }
    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && selectedId === null && results.length) {
      event.preventDefault();
      if (list.hidden) showResults();
      const move = event.key === 'ArrowDown' ? 1 : -1;
      const start = highlighted < 0 && move < 0 ? 0 : highlighted;
      if (results.length) setHighlighted((start + move + results.length) % results.length);
    } else if (event.key === 'Enter' && highlighted >= 0 && !list.hidden) {
      event.preventDefault();
      choose(results[highlighted]);
    }
  });

  grams.addEventListener('input',()=>{
    gramsChanged = true;
    updateMacros();
  });
  manual.addEventListener('click',()=>{
    selected = null;
    selectedId = null;
    updateMode();
    form.elements.p.focus();
  });

  updateMode();
  loadCatalog().then(foods=>{
    if (!form.isConnected) return;
    catalog = foods.map(food=>({...food,searchName:normalize(food.name),
      searchText:normalize([food.name,...food.aliases].join(' '))}));
    selected = catalog.find(food=>food.id === selectedId) ?? null;
    catalogStatus = selectedId !== null && !selected ? 'Món này không còn trong danh mục. Bạn vẫn có thể nhập macro thủ công.' : '';
    updateMode();
    if (gramsChanged) updateMacros();
    if (document.activeElement === name) showResults();
  }).catch(()=>{
    if (!form.isConnected) return;
    catalogStatus = 'Không tải được danh mục. Bạn vẫn có thể nhập macro thủ công.';
    updateMode();
  });

  return () => {
    const amount = grams.value === '' ? null : grams.valueAsNumber;
    if (amount !== null && (!Number.isFinite(amount) || amount < 0.1 || amount > foodPortionLimit)) {
      return 'Nhập định lượng từ 0,1 đến '+foodPortionLimit+' gram.';
    }
    if (selectedId !== null && (!amount || (!selected && gramsChanged))) {
      return 'Hãy nhập định lượng hợp lệ và chờ tải danh mục, hoặc chuyển sang nhập macro thủ công.';
    }
    return {amount:amount === null ? legacyAmount : amount+' g', grams:amount, catalog_id:selectedId};
  };
}

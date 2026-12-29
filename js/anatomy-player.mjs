// Times in the edit and times in the supplied reference are independent.
export function timeline(shots) {
  let duration = 0;
  const starts = shots.map(shot => {
    const start = duration;
    duration += shot.seconds;
    return start;
  });
  // Range controls step by .01 s. Remove only floating-point accumulation
  // at that boundary so a seek to the last tick also offers replay.
  const end = Math.round(duration * 100) / 100;
  if (Math.abs(duration - end) < 1e-9) duration = end;
  function frame(elapsed) {
    const time = Math.min(duration, Math.max(0, elapsed));
    const index = starts.findLastIndex(start => time >= start);
    const fraction = time === duration ? 1 : (time - starts[index]) / shots[index].seconds;
    return {time, index, fraction};
  }
  return {starts, duration, frame};
}

const pad = n => String(n).padStart(2, '0');
const stamp = t => pad(Math.floor(t / 60)) + ':' + pad(Math.floor(t % 60));
const $ = id => document.getElementById(id);
function add(parent, tag, text) {
  const element = document.createElement(tag);
  element.textContent = text;
  parent.append(element);
  return element;
}

export async function start(url, model) {
  const dialog = $('procedure');
  const notes = $('movieNotes');
  const steps = $('movieSteps');
  const scrub = $('movieTime');
  const play = $('playMovie');
  const status = $('movieStatus');
  const rate = $('movieSpeed');
  const stepping = $('stepMovie');
  const trial = $('trialMovie');
  let single = false;
  let speed = +rate.value;
  let compare = false;
  let stepEnd = false;
  dialog.oncancel = event => {
    event.preventDefault();
    if (expanded()) menu(false);
    else $('exitMovie').click();
  };
  const expanded = () => $('shots').classList.contains('expanded');
  dialog.focus();
  const response = await fetch(url);
  if (!response.ok) throw new Error('Missing storyboard');
  const board = await response.json();
  const {shots} = board;
  const {starts, duration, frame} = timeline(shots);
  const buttons = [];
  const controller = new AbortController();
  let current = -1;
  let time = 0;
  let animation;
  let origin;
  let stage;
  let fallback = false;
  document.title = board.title + ' · 手术演示 · 哈基米工作站';
  $('movieTitle').textContent = board.title;
  $('approach').textContent = board.approach;
  $('movieSource').textContent = board.source;
  if (board.fx) {
    dialog.classList.add('fx-study');
    const controls = $('movieSource').nextElementSibling;
    controls.textContent = '拖动旋转，双指或滚轮缩放。点「恢复视角」回到自动运镜。点「连续」可切换到单步播放。';
    const credit = controls.nextElementSibling;
    if (board.fx.dataset === 'BP3D4') {
      credit.textContent = 'BodyParts3D, © The Database Center for Life Science licensed under CC Attribution 4.0 International。含网格简化、教学切分及着色。';
      const link = add(credit, 'a', '数据和许可');
      link.href = 'https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html';
      link.target = '_blank';
      link.rel = 'noreferrer';
    }
    for (const item of board.evidence || []) {
      const p = document.createElement('p');
      const link = add(p,'a',item.label);
      link.href = item.url;
      link.target = '_blank';
      link.rel = 'noreferrer';
      p.append('　'+item.scope);
      notes.insertBefore(p,notes.querySelector('h3'));
    }
    if (board.fx.skeletal) {
      const banner = add($('movieStage'),'p','软组织层待全身模型补齐');
      banner.className = 'fx-missing';
    }
  }
  board.pending.forEach(text => add($('pendingList'), 'li', text));
  scrub.max = duration;
  $('endTime').textContent = stamp(duration);
  function reveal() {
    const item = buttons[current];
    if (item.offsetTop < steps.scrollTop || item.offsetTop + item.offsetHeight > steps.scrollTop + steps.clientHeight) {
      item.scrollIntoView({block: 'nearest'});
    }
  }
  function menu(show) {
    $('shots').classList.toggle('expanded', show);
    $('openShots').setAttribute('aria-expanded', show);
    $('movieStage').inert = dialog.querySelector('footer').inert = show;
    if (show) {
      pause();
      reveal();
      buttons[current].focus();
    } else $('openShots').focus();
  }
  $('openShots').onclick = () => menu(true);
  $('closeShots').onclick = () => menu(false);
  const mobile = matchMedia('(max-width:850px)');
  mobile.onchange = () => { if (expanded()) menu(false); };
  $('movieInfo').onclick = () => {
    pause();
    notes.showModal();
  };
  shots.forEach((shot, i) => {
    if (shot.chapter) add(steps, 'h3', shot.chapter);
    const button = add(steps, 'button', '');
    add(button, 'span', pad(i + 1));
    button.append(shot.title);
    add(button, 'time', stamp(starts[i]));
    button.onclick = () => {
      if (expanded()) menu(false);
      jump(i);
    };
    buttons.push(button);
  });
  function render(elapsed) {
    const {time: t, index, fraction} = frame(elapsed);
    const shot = shots[index];
    time = t;
    const part = shot.second && fraction*shot.seconds >= shot.second.at ? shot.second : shot;
    if ($('shotTitle').textContent !== part.title) $('shotTitle').textContent = part.title;
    if (current !== index) {
      buttons[current]?.removeAttribute('aria-current');
      current = index;
      buttons[index].setAttribute('aria-current', 'step');
      $('shotCount').textContent = pad(index + 1) + ' / ' + pad(shots.length);
      $('shotMode').textContent = (shot.note || board.mode) + ' · 非患者模型';
      for (const part of [dialog.querySelector('.movie-heading'), $('caption')]) {
        part.classList.remove('enter');
        if (animation) requestAnimationFrame(() => part.classList.add('enter'));
      }
      trial.hidden = fallback || !shot.comparison;
      compare = false;
      trial.setAttribute('aria-pressed',compare);
      trial.textContent = compare ? '试模 · 返回' : '试模对照';
      $('movieCanvas').setAttribute('aria-label', shot.action);
      $('prevShot').disabled = !index;
      $('nextShot').disabled = index === shots.length - 1;
      if (!mobile.matches || expanded()) reveal();
    }
    const comma = part.caption.indexOf('，');
    const progress = (fraction*shot.seconds-(part.at || 0))/(shot.seconds-(part.at || 0));
    const phrase = animation && comma > 0 && progress < .33 ? part.caption.slice(0,comma) : part.caption;
    if ($('caption').textContent !== phrase) $('caption').textContent = phrase;
    if (fallback) status.textContent = '三维画面不可用 · 文字分镜\n' + shot.action + '\n' + shot.labels.map(row => row[0]).join('  ·  ');
    scrub.value = time;
    $('nowTime').textContent = stamp(time);
    scrub.setAttribute('aria-valuetext', stamp(time) + ' ' + part.title);
    stage?.draw(shot, fraction, Boolean(animation), compare);
  }
  function syncPlay() {
    play.setAttribute('aria-label', animation ? '暂停' : time === duration ? '重播' : '播放');
    $('playIcon').setAttribute('d', animation ? 'M5 4h5v16H5ZM14 4h5v16h-5Z' : 'M7 4v16l13-8Z');
  }
  function pause() {
    cancelAnimationFrame(animation);
    const playing = Boolean(animation);
    animation = null;
    if (playing) render(time);
    syncPlay();
  }
  function tick(now) {
    const target = Math.max(time, (now-origin)*speed/1000);
    const boundary = starts[current+1];
    if (single && target >= boundary) {
      stepEnd = true;
      render(boundary-.01);
      pause();
      return;
    }
    render(target);
    if (time === duration) pause();
    else animation = requestAnimationFrame(tick);
  }
  function seek(t) {
    stepEnd = false;
    render(t);
    origin = performance.now() - time * 1000 / speed;
    if (time === duration) pause();
    else syncPlay();
  }
  function jump(index) {
    if (starts[index] == null) return;
    // Scrub to the working pose for manual inspection.
    seek(starts[index] + (animation || single ? 0 : shots[index].seconds*.5));
  }
  play.onclick = () => {
    if (animation) return pause();
    if (time === duration) seek(0);
    if (stepEnd) seek(starts[current+1]);
    origin = performance.now() - time * 1000 / speed;
    animation = requestAnimationFrame(tick);
    syncPlay();
  };
  rate.onchange = () => {
    speed = +rate.value;
    origin = performance.now() - time * 1000 / speed;
  };
  stepping.onclick = () => {
    single = !single;
    stepping.textContent = single ? '单步' : '连续';
    stepping.setAttribute('aria-pressed',single);
  };
  trial.onclick = () => {
    pause();
    compare = !compare;
    trial.textContent = compare ? '试模 · 返回' : '试模对照';
    trial.setAttribute('aria-pressed',compare);
    render(time);
  };
  $('prevShot').onclick = () => jump(current - 1);
  $('nextShot').onclick = () => jump(current + 1);
  scrub.oninput = () => seek(scrub.valueAsNumber);
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  dialog.addEventListener('keydown', event => {
    if (event.target === rate || notes.open || event.altKey || event.metaKey || event.ctrlKey) return;
    if (expanded()) {
      if (event.key === 'Escape') {
        event.preventDefault();
        menu(false);
      }
      return;
    }
    if (event.code === 'Space' && event.target.tagName !== 'BUTTON') {
      event.preventDefault();
      play.click();
    }
    if (event.target !== scrub && ['ArrowRight', 'ArrowLeft'].includes(event.key)) {
      event.preventDefault();
      jump(current + (event.key === 'ArrowRight' ? 1 : -1));
    }
  });
  function unavailable() {
    fallback = true;
    controller.abort();
    stage = null;
    $('movieCanvas').hidden = $('movieLabels').hidden = true;
    $('movieTools').textContent = '';
    trial.hidden = $('resetMovie').hidden = true;
    render(time);
  }
  play.disabled = true;
  render(0);
  status.textContent = '正在载入三维模型…';
  const timeout = setTimeout(() => controller.abort(), 30000);
  try {
    const {createStage} = board.fx
      ? await import(JSON.parse($('anatomyData').content.textContent).fractureStage)
      : await import('./anatomy-stage.mjs');
    stage = await createStage(board, model, $('movieCanvas'), $('movieLabels'), controller.signal, {
      reset: $('resetMovie'), tools: $('movieTools'),
      refresh() { if (!animation && stage) render(time); },
      progress(n,total,label='正在载入三维模型') {
        if (!fallback) status.textContent = label + ' · ' + n + ' / ' + total;
      }
    });
    $('movieCanvas').addEventListener('webglcontextlost', unavailable, {once: true});
    new ResizeObserver(() => { if (stage && !animation) render(time); }).observe($('movieStage'));
    render(time);
    status.textContent = '';
  } catch {
    unavailable();
  } finally {
    clearTimeout(timeout);
    play.disabled = false;
  }
}

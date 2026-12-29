// Times in the edit and times in the supplied reference are independent.
export function timeline(shots) {
  let duration = 0;
  const starts = shots.map(shot => {
    const start = duration;
    duration += shot.seconds;
    return start;
  });
  function frame(elapsed) {
    const time = Math.min(duration, Math.max(0, elapsed));
    const index = starts.findLastIndex(start => time >= start);
    return {time, index, fraction: (time - starts[index]) / shots[index].seconds};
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
    if (current !== index) {
      buttons[current]?.removeAttribute('aria-current');
      current = index;
      buttons[index].setAttribute('aria-current', 'step');
      $('shotCount').textContent = pad(index + 1) + ' / ' + pad(shots.length);
      $('shotTitle').textContent = shot.title;
      $('shotMode').textContent = (shot.note || board.mode) + ' · 非患者模型';
      $('caption').textContent = shot.caption;
      $('movieCanvas').setAttribute('aria-label', shot.action);
      $('prevShot').disabled = !index;
      $('nextShot').disabled = index === shots.length - 1;
      if (!mobile.matches || expanded()) reveal();
    }
    if (fallback) status.textContent = '三维画面不可用 · 文字分镜\n' + shot.action + '\n' + shot.labels.map(row => row[0]).join('  ·  ');
    scrub.value = time;
    $('nowTime').textContent = stamp(time);
    scrub.setAttribute('aria-valuetext', stamp(time) + ' ' + shot.title);
    stage?.draw(shot, fraction);
  }
  function syncPlay() {
    play.setAttribute('aria-label', animation ? '暂停' : time === duration ? '重播' : '播放');
    $('playIcon').setAttribute('d', animation ? 'M5 4h5v16H5ZM14 4h5v16h-5Z' : 'M7 4v16l13-8Z');
  }
  function pause() {
    cancelAnimationFrame(animation);
    animation = null;
    syncPlay();
  }
  function tick(now) {
    render(Math.max(time, (now - origin) / 1000));
    if (time === duration) pause();
    else animation = requestAnimationFrame(tick);
  }
  function seek(t) {
    render(t);
    origin = performance.now() - time * 1000;
    if (time === duration) pause();
    else syncPlay();
  }
  function jump(index) {
    if (starts[index] != null) seek(starts[index]);
  }
  play.onclick = () => {
    if (animation) return pause();
    if (time === duration) seek(0);
    origin = performance.now() - time * 1000;
    animation = requestAnimationFrame(tick);
    syncPlay();
  };
  $('prevShot').onclick = () => jump(current - 1);
  $('nextShot').onclick = () => jump(current + 1);
  scrub.oninput = () => seek(scrub.valueAsNumber);
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  dialog.addEventListener('keydown', event => {
    if (notes.open || event.altKey || event.metaKey || event.ctrlKey) return;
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
    stage = null;
    fallback = true;
    $('movieCanvas').hidden = $('movieLabels').hidden = true;
    dialog.querySelector('.movie-dissolve')?.remove();
    render(time);
  }
  play.disabled = true;
  render(0);
  status.textContent = '正在载入三维模型…';
  const timeout = setTimeout(() => controller.abort(), 30000);
  try {
    const {createStage} = await import('./anatomy-stage.mjs');
    stage = await createStage(board, model, $('movieCanvas'), $('movieLabels'), controller.signal);
    $('movieCanvas').addEventListener('webglcontextlost', unavailable, {once: true});
    new ResizeObserver(() => stage?.draw(shots[current], frame(time).fraction)).observe($('movieStage'));
    render(time);
    status.textContent = '';
  } catch {
    unavailable();
  } finally {
    clearTimeout(timeout);
    play.disabled = false;
  }
}

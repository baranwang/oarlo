const demo = document.querySelector('#demo');
const play = document.querySelector('#play');
const language = document.querySelector('#language');
const phone = demo.querySelector('.phone');
const request = demo.querySelector('.request');
const result = demo.querySelector('.result');
const reset = demo.querySelector('#reset');
const allow = demo.querySelector('#allow');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const { animate, inView, stagger } = Motion;
const review = demo.querySelector('#review');
const macChoice = demo.querySelector('#mac-choice');
const copy = {
  waiting: [['', '']],
  running: [['正在运行测试', 'Running tests'], ['已允许，Mac 正在运行测试。', 'Approved. Your Mac is running the tests.']],
  passed: [['3 项测试全部通过', 'All 3 tests passed'], ['登录后已能正常跳转到首页。', 'Signing in now opens the home page.']],
  denied: [['已拒绝，命令未执行', 'Denied. Command skipped.'], ['已保留改动，稍后可以在电脑上测试。', 'Your changes are saved. Test them later on your Mac.']],
};
let english = new URLSearchParams(location.search).get('lang') === 'en';
let phase = reduced.matches ? 'waiting' : 'editing';
let playing = !reduced.matches;
let onScreen = false;
let timer;
let pulse;
let returnFocus = allow;

function render() {
  const [status, detail] = copy[phase] ?? copy.waiting;
  demo.dataset.phase = phase;
  play.classList.toggle('playing', playing);
  play.querySelector('span').textContent = playing ? (english ? 'Try it yourself' : '亲自试试') : (english ? 'Play demo' : '播放演示');
  demo.querySelector('.host-status').setAttribute('aria-live', playing ? 'off' : 'polite');
  demo.querySelector('.host-status').textContent = status[+english];
  review.hidden = phase !== 'waiting';
  if (review.hidden) {
    macChoice.hidden = true;
    review.setAttribute('aria-expanded', 'false');
  }
  phone.inert = phase === 'editing';
  request.hidden = !!detail;
  result.hidden = !detail;
  result.querySelector('strong').textContent = status[+english];
  result.querySelector('p').textContent = detail?.[+english] ?? '';
}

const labels = document.querySelectorAll('[data-en]');
for (const el of labels) el.dataset.zh = el.getAttribute('aria-label') ?? el.content ?? el.textContent;
function translate() {
  document.documentElement.lang = english ? 'en' : 'zh-CN';
  for (const link of document.querySelectorAll('[data-doc]')) {
    link.href = `${english ? '/en' : ''}/docs/${link.dataset.doc}`;
  }
  for (const el of labels) {
    const text = english ? el.dataset.en : el.dataset.zh;
    if (el.hasAttribute('aria-label')) el.setAttribute('aria-label', text);
    else if (el.tagName === 'META') el.content = text;
    else el.textContent = text;
  }
  render();
}
language.onclick = () => {
  english = !english;
  translate();
  const url = new URL(location.href);
  if (english) url.searchParams.set('lang', 'en');
  else url.searchParams.delete('lang');
  if (location.protocol !== 'file:') history.replaceState(null, '', url);
};
translate();

function reveal(selector, distance, delay = 0) {
  if (reduced.matches) return;
  animate(selector, { opacity: [0, 1], y: [distance, 0] }, { duration: .55, ease: [.22, 1, .36, 1], delay });
}

// Only the unattended preview may approve a simulated command automatically.
function schedule() {
  clearTimeout(timer);
  pulse?.cancel();
  if (!playing || !onScreen || document.hidden) return;
  if (phase === 'editing') {
    reveal('.prompt, .tool-row, .thread p, .patch', 10, stagger(.22));
    timer = setTimeout(() => change('waiting'), 1650);
  } else if (phase === 'waiting') {
    if (!reduced.matches) pulse = animate(allow, { scale: [1, 1.05, .96, 1] }, { delay: 5, duration: .8 });
    timer = setTimeout(() => change('running', allow), 5650);
  } else if (phase === 'running') {
    timer = setTimeout(() => change('passed'), 2100);
  } else {
    timer = setTimeout(() => change('editing'), 3800);
  }
}
function sendApproval() {
  const badge = demo.querySelector('.receipt');
  const stage = demo.getBoundingClientRect();
  const center = el => {
    const box = el.getBoundingClientRect();
    return [box.left - stage.left + (box.width - badge.offsetWidth) / 2,
            box.top - stage.top + (box.height - badge.offsetHeight) / 2];
  };
  const [x, y] = center(allow);
  const [endX, endY] = center(review);
  animate(badge, {
    x: [x, (x + endX) / 2, endX], y: [y, endY - 42, endY],
    opacity: [0, 1, 1, 0], scale: [.5, 1.08, .65],
  }, { duration: .72, ease: 'easeInOut' });
}
function change(next, source) {
  const sent = source === allow && !reduced.matches;
  if (sent) sendApproval();
  phase = next;
  render();
  if (next !== 'editing') {
    if (next === 'waiting') reveal('#review', 5);
    else reveal('.host-status', 5, sent ? .5 : 0);
    if (next === 'running') reveal('.test-log code', 6, stagger(.35, { startDelay: sent ? .5 : 0 }));
    if (!result.hidden) reveal('.result', 9);
  }
  schedule();
}
function takeOver() {
  if (!playing) return;
  playing = false;
  render();
  schedule();
}
review.onfocus = takeOver;
review.onclick = () => {
  takeOver();
  macChoice.hidden = !macChoice.hidden;
  review.setAttribute('aria-expanded', String(!macChoice.hidden));
};
for (const button of demo.querySelectorAll('.choice button, #mac-choice button')) {
  button.onpointerenter = button.onfocus = takeOver;
  button.onclick = () => {
    returnFocus = macChoice.contains(button) ? review : button;
    playing = false;
    const approved = button === allow || button.id === 'mac-allow';
    change(approved ? 'running' : 'denied', button);
    reset.focus({ preventScroll: true });
    if (approved) timer = setTimeout(() => change('passed'), 1900);
  };
}
reset.onclick = () => {
  playing = false;
  change('waiting');
  returnFocus.focus({ preventScroll: true });
};
play.onclick = () => {
  if (playing) {
    playing = false;
    change('waiting');
    allow.focus({ preventScroll: true });
  } else {
    playing = true;
    change(reduced.matches ? 'waiting' : 'editing');
  }
  const bounds = demo.getBoundingClientRect();
  if (bounds.top + bounds.height * .85 > innerHeight) demo.scrollIntoView({ block: 'center' });
};
reduced.addEventListener('change', takeOver);
inView(demo, () => {
  onScreen = true;
  schedule();
  return () => { onScreen = false; if (playing) schedule(); };
}, { amount: .3 });
document.addEventListener('visibilitychange', () => { if (playing) schedule(); });
reveal('.intro > h1, .intro > p, .actions', 15, stagger(.08));
reveal('.claude-window', 25, .12);
inView('.features', () => reveal('article', 18, stagger(.1)));

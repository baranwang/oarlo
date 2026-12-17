// Coordinates follow the original 1983 × 793 painting. Only the lake needs redrawing.
const landscape = document.querySelector('.landscape');
const plate = landscape.querySelector('.plate');
const boat = landscape.querySelector('.boat');
const water = landscape.querySelector('canvas').getContext('2d');
const pause = document.querySelector('#pause');
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const narrowLake = matchMedia('(max-width: 700px)');
const { sin, cos } = Math;

function paint(t) {
  // Draw moving strips below the shoreline. Nearby waves displace more than distant ones.
  const x = narrowLake.matches ? 627 + 21 * sin(t * .15) : 1580 + 55 * sin(t * .15);
  const y = (narrowLake.matches ? 30 : 64) + 1.5 * sin(t * 1.8);
  for (let row = 0; row < 233; row += 2) {
    const depth = row / 233;
    const shift = depth * (7 * sin(row * .31 + t * 1.7) + 5 * cos(row * .16 - t * 2.2));
    const swell = depth * 1.8 * sin(row * .12 + t * 1.4);
    water.drawImage(plate, 13 + shift, Math.min(791, 560 + row + swell), 1957, 2, 0, row, 1983, 2);
    if (row > y + 54 && row < y + 150) {
      water.drawImage(boat, 0, row - y, 159, 2, x + shift * 1.4, row, 159, 2);
    }
  }
  water.drawImage(boat, 0, 0, 159, 55, x, y, 159, 55);
  water.fillStyle = 'white';
  for (let i = 1; i <= 110; i++) {
    const brightness = Math.max(0, sin(i * 38 + t * 1.5)) ** 4;
    const row = (i * 73) % 226;
    water.globalAlpha = brightness * .8;
    water.fillRect((i * 347) % 1983 + 8 * sin(t + i), row + sin(t + i), 4 + brightness * 18, .6 + row / 190);
  }
  water.globalAlpha = 1;
}

let visible = false;
let last = 0;
let elapsed = 0;
let frame;
function tick(now) {
  if (now - last >= 40) {
    elapsed += Math.min(80, now - last);
    paint(elapsed / 1000);
    last = now;
  }
  frame = requestAnimationFrame(tick);
}

function updateLake() {
  const paused = pause.getAttribute('aria-pressed') === 'true';
  const moving = visible && !document.hidden && !paused && !reduce.matches;
  landscape.classList.toggle('moving', moving);
  cancelAnimationFrame(frame);
  if (moving) frame = requestAnimationFrame(tick);
}

Promise.all([plate.decode(), boat.decode()]).then(() => {
  paint(0);
  landscape.classList.add('ready');
  pause.hidden = false;
  pause.onclick = () => {
    pause.setAttribute('aria-pressed', pause.getAttribute('aria-pressed') !== 'true');
    updateLake();
  };
  narrowLake.addEventListener('change', () => paint(elapsed / 1000));
  reduce.addEventListener('change', updateLake);
  document.addEventListener('visibilitychange', updateLake);
  Motion.inView(landscape, () => {
    visible = true;
    updateLake();
    return () => { visible = false; updateLake(); };
  });
}).catch(error => console.warn('Static lake:', error));

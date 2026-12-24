// Celebrations and sounds. No audio files: tones are generated.
let ctx;
const KEY = 'counters.muted';
export const soundOn = () => localStorage.getItem(KEY) !== '1';
export const toggleSound = () => localStorage.setItem(KEY, soundOn() ? '1' : '0');

function tone(freq, at, length, volume, type = 'sine') {
  if (!soundOn()) return;
  ctx ??= new AudioContext();
  ctx.resume();
  const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + at;
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(volume, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + length);
  o.connect(g).connect(ctx.destination);
  o.start(t); o.stop(t + length);
}
export const click = () => { tone(420, 0, 0.06, 0.12, 'triangle'); tone(640, 0.05, 0.08, 0.1, 'triangle'); };
export const chime = () => [523, 659, 784].forEach((f, i) => tone(f, i * 0.09, 0.45, 0.12));
const fanfare = () => [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.12, 0.7, 0.14));

export function burst(node, colours = ['#ffd34d', '#fff3c4', '#f2b84b']) {
  chime();
  if (matchMedia('(prefers-reduced-motion:reduce)').matches) return;
  const r = node.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
  for (let i = 0; i < 28; i++) {
    const s = document.createElement('i'), a = Math.random() * 2 * Math.PI, d = 70 + Math.random() * 150;
    s.className = 'spark';
    Object.assign(s.style, { left: `${x}px`, top: `${y}px`, background: colours[i % colours.length] });
    document.body.append(s);
    s.animate([{ transform: 'none', opacity: 1 }, { transform: `translate(${Math.cos(a) * d}px,${Math.sin(a) * d + 60}px) rotate(${d * 3}deg)`, opacity: 0 }],
      { duration: 800 + Math.random() * 500, easing: 'cubic-bezier(.1,.7,.4,1)' }).onfinish = () => s.remove();
  }
}

// Full-screen moments are shown one after the other. A tap skips to the next.
const queue = [], box = document.querySelector('#levelup');
let timer, current;
export function celebrate(title, big, colour, text = '', then) {
  queue.push({ title, big, colour, text, then });
  if (!current) next();
}
function next() {
  clearTimeout(timer);
  const done = current;
  current = queue.shift();
  if (!current) { box.classList.remove('on'); done?.then?.(); return; }
  done?.then?.();
  box.classList.remove('on'); box.offsetWidth;
  box.style.setProperty('--c', current.colour);
  box.querySelector('small').textContent = current.title;
  const b = box.querySelector('b');
  b.textContent = current.big; b.className = typeof current.big === 'string' ? 'word' : '';
  box.querySelector('span').textContent = current.text;
  box.classList.add('on');
  navigator.vibrate?.([40, 60, 120]);
  fanfare(); burst(b);
  timer = setTimeout(next, 1900);
}
box.onclick = next;

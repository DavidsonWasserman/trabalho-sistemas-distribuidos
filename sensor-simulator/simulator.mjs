// Simulador de leituras da estufa: grava um ponto no bucket horticultura a cada N segundos.

const host = process.env.INFLUX_HOST ?? 'http://influxdb:8086';
const org = process.env.INFLUX_ORG ?? 'horticultura-local';
const bucket = process.env.INFLUX_BUCKET ?? 'horticultura';
const token = process.env.SIMULATOR_TOKEN ?? '';
const intervalMs = Number(process.env.SIMULATOR_INTERVAL_SECONDS || 10) * 1000;
const spikeChance = Number(process.env.SIMULATOR_SPIKE_PROBABILITY || 0.05);
const retryMs = 10_000;

const limit = (name, fallback) => Number(process.env[name] || fallback);
const alerts = {
  temperature: { min: limit('ALERT_TEMPERATURE_MIN', 18), max: limit('ALERT_TEMPERATURE_MAX', 30) },
  humidity: { min: limit('ALERT_HUMIDITY_MIN', 55), max: limit('ALERT_HUMIDITY_MAX', 85) },
  pressure: { min: limit('ALERT_PRESSURE_MIN', 100500), max: limit('ALERT_PRESSURE_MAX', 102000) },
};

// Faixa normal de cada campo: sempre dentro dos limites de alerta (que valem com <= e >=).
const band = (key, lo, hi, margin) => {
  const safeLo = alerts[key].min + margin;
  const safeHi = alerts[key].max - margin;
  const range = { lo: Math.max(lo, safeLo), hi: Math.min(hi, safeHi) };
  // Se os limites do .env não comportam a faixa padrão, usa a folga entre eles.
  return range.lo < range.hi ? range : { lo: safeLo, hi: safeHi };
};
const ranges = {
  temperature: band('temperature', 22, 29, 0.5),
  humidity: band('humidity', 58, 82, 0.5),
  pressure: band('pressure', 101000, 101600, 1),
  rssi: { lo: -75, hi: -55 },
};
const steps = { temperature: 0.3, humidity: 0.8, pressure: 8, rssi: 1.5 };

const clamp = (v, { lo, hi }) => Math.min(hi, Math.max(lo, v));
const noise = (step) => (Math.random() * 2 - 1) * step;
const state = Object.fromEntries(
  Object.entries(ranges).map(([k, r]) => [k, k === 'pressure' ? clamp(101300, r) : (r.lo + r.hi) / 2]),
);

function nextReading() {
  for (const key of Object.keys(state)) state[key] = clamp(state[key] + noise(steps[key]), ranges[key]);
  const reading = { ...state };
  if (Math.random() < spikeChance) {
    const key = ['temperature', 'humidity', 'pressure'][Math.floor(Math.random() * 3)];
    const up = Math.random() < 0.5;
    const span = (alerts[key].max - alerts[key].min) * 0.1;
    reading[key] = up ? alerts[key].max + span : alerts[key].min - span;
    reading.spike = key;
  }
  return reading;
}

const format = (r) => ({
  temperature: r.temperature.toFixed(1),
  humidity: r.humidity.toFixed(1),
  pressure: Math.round(r.pressure),
  rssi: Math.round(r.rssi),
});

async function write(reading) {
  const v = format(reading);
  const line = `measurements temperature=${v.temperature},humidity=${v.humidity},pressure=${v.pressure},rssi=${v.rssi} ${Math.floor(Date.now() / 1000)}`;
  const url = `${host}/api/v2/write?org=${encodeURIComponent(org)}&bucket=${encodeURIComponent(bucket)}&precision=s`;
  const res = await fetch(url, { method: 'POST', headers: { Authorization: `Token ${token}` }, body: line });
  if (!res.ok) throw new Error(`InfluxDB respondeu ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const spike = reading.spike ? ` (pico em ${reading.spike})` : '';
  console.log(`leitura gravada: temperature=${v.temperature} humidity=${v.humidity} pressure=${v.pressure} rssi=${v.rssi}${spike}`);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

console.log(`simulador iniciado: intervalo de ${intervalMs / 1000}s, chance de pico ${spikeChance}`);
for (;;) {
  if (!token) {
    console.log(`SIMULATOR_TOKEN não definido; nova tentativa em ${retryMs / 1000}s`);
    await sleep(retryMs);
    continue;
  }
  try {
    await write(nextReading());
    await sleep(intervalMs);
  } catch (err) {
    console.log(`falha ao gravar (${err.message}); nova tentativa em ${retryMs / 1000}s`);
    await sleep(retryMs);
  }
}

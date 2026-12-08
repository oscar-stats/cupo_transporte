const rural = ['Mirador del Río', 'La Ceiba Alta', 'Portal del Bosque'];
const city = 'Centro Urbano Valle';
const routes = { ida: [...rural, city], vuelta: [city, ...rural.slice().reverse()] };
const key = 'cupo-cali-pages-v1';
const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Bogota' }).format();
const stops = (direction, times) => routes[direction].map((name, index) => ({ name, time: times[index] }));
const save = state => localStorage.setItem(key, JSON.stringify(state));

function load() {
  const state = JSON.parse(localStorage.getItem(key) || '{"trips":[],"reservations":[]}');
  if (!state.trips.some(trip => trip.date === today())) {
    const examples = [
      ['ida', 'Minibús DEMO-19', 19, 0, ['07:00','07:15','07:30','08:10']],
      ['ida', 'Buseta DEMO-25', 25, 24, ['09:30','09:45','10:00','10:40']],
      ['ida', 'Bus DEMO-40', 40, 40, ['11:00','11:15','11:30','12:10']],
      ['vuelta', 'Buseta DEMO-25', 25, 0, ['16:00','16:40','16:55','17:10']]
    ];
    for (const [direction, vehicle, capacity, occupied, times] of examples) {
      const id = state.trips.length + 1;
      state.trips.push({ id, direction, vehicle, capacity, fare: 6500, date: today(), stops: stops(direction, times) });
      for (let i = 0; i < occupied; i++) state.reservations.push({
        code: `D${id}-${i + 1}`, departure: id, origin: i % 3, destination: 3,
        name: `Pasajero de prueba ${i + 1}`, status: 'reservado'
      });
    }
    save(state);
  }
  return state;
}

function run(path, body) {
  const state = load();
  const reservations = id => state.reservations.filter(row => row.departure === id && row.status !== 'cancelado');
  const url = new URL(path, 'https://demo.invalid');
  if (url.pathname === '/config') return { routes, today: today() };
  if (url.pathname === '/salidas') {
    if (body === undefined) return state.trips
      .filter(trip => trip.date === url.searchParams.get('fecha'))
      .sort((a, b) => a.stops[0].time.localeCompare(b.stops[0].time))
      .map(trip => {
        const list = reservations(trip.id);
        return { ...trip, reserved: list.length, available: trip.capacity - list.length,
          boarded: list.filter(row => row.status === 'embarcado').length };
      });
    const { date, direction, vehicle, capacity, fare, times } = body;
    if (times.some((time, i) => !time || (i && times[i - 1] >= time))) throw new Error('Completa los horarios en orden ascendente.');
    const id = state.trips.length + 1;
    state.trips.push({ id, date, direction, vehicle, capacity, fare, stops: stops(direction, times) });
    save(state);
    return { id };
  }
  const manifest = url.pathname.match(/^\/salidas\/(\d+)\/lista$/);
  if (manifest) return reservations(Number(manifest[1])).sort((a, b) => a.origin - b.origin);
  let row;
  if (url.pathname === '/reservas' && body) {
    const trip = state.trips.find(trip => trip.id === body.id);
    if (!trip || reservations(trip.id).length >= trip.capacity) throw new Error('Se agotaron los cupos para esta salida.');
    const name = body.name.trim();
    if (name.length < 2) throw new Error('Escribe un nombre ficticio.');
    let code;
    do { code = crypto.randomUUID().slice(0, 8).toUpperCase(); }
    while (state.reservations.some(row => row.code === code));
    row = { code, departure: trip.id, origin: body.origin, destination: body.destination, name, status: 'reservado' };
    state.reservations.push(row);
    save(state);
  } else {
    const match = url.pathname.match(/^\/reservas\/([A-Z0-9-]+)(?:\/(cancelar|embarcar))?$/);
    row = state.reservations.find(row => row.code === match?.[1]);
    if (!row) throw new Error('No encontramos ese código.');
    if (match[2]) {
      const next = match[2] === 'cancelar' ? 'cancelado' : 'embarcado';
      if (row.status !== 'reservado' && row.status !== next) throw new Error('La reserva ya cambió de estado.');
      row.status = next;
      save(state);
    }
  }
  const trip = state.trips.find(trip => trip.id === row.departure);
  return { ...row, date: trip.date, fare: trip.fare, origin: trip.stops[row.origin], destination: trip.stops[row.destination] };
}

export async function api(path, body) {
  if (navigator.locks) return navigator.locks.request(key, () => run(path, body));
  return run(path, body);
}

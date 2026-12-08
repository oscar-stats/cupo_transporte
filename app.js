const main = document.querySelector('main');
const dialog = document.querySelector('dialog');
const money = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 });
const dateLabel = new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const formatDate = date => dateLabel.format(new Date(date));
const escape = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const formData = form => Object.fromEntries(new FormData(form));
const selection = { origin: '', destination: '', date: '' };
let config;
let trips = [];
let operatorDate;
let openId;
let requestNumber = 0;

async function api(path, body) {
  const options = body === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  };
  const response = await fetch('/api' + path, options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}
const options = values => values.map(value => `<option>${escape(value)}</option>`).join('');
const status = value => ({ reservado: 'Reservado', cancelado: 'Cancelado', embarcado: 'Embarcado' })[value];
const direction = value => value === 'ida' ? 'Ida' : 'Vuelta';
const formError = message => `<p class="error" role="alert">${escape(message)}</p>`;
const blank = message => `<p class="panel subtle">${escape(message)}</p>`;

function showDialog(title, content) {
  dialog.innerHTML = `<div class="dialog-head"><h2 id="dialog-title">${escape(title)}</h2>
    <button type="button" class="secondary" data-action="close">Cerrar</button></div>${content}`;
  if (!dialog.open) dialog.showModal();
}
function setFeedback(container, message, error = true) {
  const feedback = container.querySelector('.feedback');
  feedback.classList.toggle('error', error);
  feedback.textContent = message;
}
function destinationOptions(form) {
  const origin = form.elements.origin.value;
  const allowed = origin === config.routes.ida.at(-1) ? config.routes.vuelta.slice(1) : [config.routes.ida.at(-1)];
  form.elements.destination.innerHTML = options(allowed);
  if (allowed.includes(selection.destination)) form.elements.destination.value = selection.destination;
}
function showPassenger() {
  main.innerHTML = `
    <section class="hero" aria-labelledby="headline">
      <div><h1 id="headline">Reserva tu cupo<br><em>hacia Cali.</em></h1>
      <p>Viaja en una salida compartida desde una parada de tu corregimiento.</p></div>
      <div class="route-art"><ol aria-label="Recorrido de ida de ejemplo">${config.routes.ida.map(stop => `<li>${escape(stop)}</li>`).join('')}</ol></div>
    </section>
    <section class="panel search" aria-labelledby="search-title">
      <h2 id="search-title">Busca tu salida</h2>
      <form class="search-grid" id="search">
        <label>Parada de origen<select name="origin">${options(config.routes.ida)}</select></label>
        <label>Destino<select name="destination"></select></label>
        <label>Fecha<input name="date" type="date" required min="${config.today}"></label>
        <button>Buscar salidas</button>
      </form>
    </section>
    <section aria-labelledby="results-title">
      <div class="section-head"><h2 id="results-title">Salidas</h2>
        <button type="button" class="secondary" data-action="lookup">Consultar reserva</button></div>
      <div id="results" class="results" aria-live="polite"></div>
    </section>`;
  const form = main.querySelector('#search');
  form.elements.origin.value = selection.origin;
  form.elements.date.value = selection.date;
  destinationOptions(form);
  form.elements.origin.addEventListener('change', () => destinationOptions(form));
  loadPassenger();
}
async function loadPassenger() {
  const results = main.querySelector('#results');
  if (!results) return;
  const request = ++requestNumber;
  const { date, origin, destination } = selection;
  results.innerHTML ||= '<p class="subtle">Buscando salidas…</p>';
  try {
    const rows = await api(`/salidas?fecha=${date}`);
    if (request !== requestNumber || !results.isConnected) return;
    trips = rows.flatMap(row => {
      const from = row.stops.findIndex(stop => stop.name === origin);
      const to = row.stops.findIndex(stop => stop.name === destination);
      return from >= 0 && to > from && (row.direction === 'ida' ? to === 3 : from === 0)
        ? [{ ...row, from, to }] : [];
    });
    results.innerHTML = trips.map(trip => `<article class="panel trip">
      <div><div class="time">${trip.stops[trip.from].time}</div><span class="small subtle">Abordaje</span></div>
      <div><h3>${escape(destination)}</h3><div class="small subtle">${escape(trip.vehicle)}</div>
        <span class="badge ${trip.available ? '' : 'full'}">${trip.available ? `${trip.available} ${trip.available === 1 ? 'cupo' : 'cupos'}` : 'Agotada'}</span></div>
      <div class="price">${money.format(trip.fare)}<div class="small subtle">COP</div></div>
      <button data-action="book" data-id="${trip.id}" ${trip.available ? '' : 'disabled'}>${trip.available ? 'Reservar' : 'Agotada'}</button>
    </article>`).join('') || blank('No hay salidas para esta búsqueda. Prueba con otra fecha.');
  } catch (error) {
    if (request === requestNumber && results.isConnected) results.innerHTML = formError(error.message);
  }
}
function bookDialog(id) {
  const trip = trips.find(row => row.id === id);
  if (!trip) return;
  const from = trip.stops[trip.from];
  showDialog('Reserva un cupo', `<form id="book" class="stack" data-id="${id}" data-origin="${trip.from}" data-destination="${trip.to}">
    <p class="subtle">${escape(from.name)} · ${from.time} · ${formatDate(trip.date)} · ${money.format(trip.fare)} COP</p>
    <label>¿Para quién reservas?<select name="relation"><option value="propia">Para mí</option><option value="otra">Para otra persona</option></select></label>
    <label>Nombre ficticio del pasajero<input name="name" placeholder="Ej. Camila Demo" minlength="2" maxlength="80" required autocomplete="off"></label>
    <label>Teléfono ficticio de contacto<input name="phone" value="0000000000" readonly inputmode="numeric"></label>
    <p class="feedback" role="status"></p><button>Confirmar reserva</button>
  </form>`);
}
function ticketDialog(ticket, title = 'Tu reserva') {
  const { code, name, date, origin, destination, fare } = ticket;
  const details = [
    ['Pasajero', name], ['Estado', status(ticket.status)], ['Fecha', formatDate(date)],
    ['Hora estimada', origin.time], ['Parada', origin.name],
    ['Destino', destination.name], ['Tarifa', `${money.format(fare)} COP`]
  ];
  showDialog(title, `<div class="stack"><p>Código de reserva</p><div><strong class="code">${escape(code)}</strong></div>
    <dl class="ticket-detail">${details.map(([label, value]) => `<div><dt>${label}</dt><dd>${escape(value)}</dd></div>`).join('')}</dl>
    <p class="feedback" role="status"></p>
    ${ticket.status === 'reservado' ? `<button class="secondary danger" data-action="ask-cancel" data-code="${escape(code)}">Cancelar reserva</button>` : ''}
  </div>`);
}
function showOperator() {
  main.innerHTML = `
    <header class="operator-head"><h1>Panel de despacho</h1><p class="subtle">Salidas y listas de embarque</p></header>
    <section class="panel operator-controls" aria-label="Controles de despacho">
      <label>Fecha<input id="operator-date" type="date" value="${operatorDate}" required></label>
      <button class="secondary" data-action="refresh">Actualizar</button>
      <button data-action="publish">Publicar salida</button>
    </section>
    <div class="section-head"><h2 id="operator-title">Salidas del día</h2></div>
    <section id="operator-results" class="results" aria-labelledby="operator-title"></section>`;
  main.querySelector('#operator-date').addEventListener('change', event => {
    if (!event.target.value) return;
    operatorDate = event.target.value;
    openId = undefined;
    loadOperator();
  });
  loadOperator();
}
async function loadOperator() {
  const results = main.querySelector('#operator-results');
  if (!results) return;
  const request = ++requestNumber;
  results.innerHTML ||= '<p class="subtle">Cargando salidas…</p>';
  try {
    const rows = await api(`/salidas?fecha=${operatorDate}`);
    if (request !== requestNumber || !results.isConnected) return;
    const selected = rows.find(row => row.id === openId);
    const passengers = selected ? await api(`/salidas/${openId}/lista`) : [];
    if (request !== requestNumber || !results.isConnected) return;
    results.innerHTML = rows.map(row => {
      const expanded = row.id === openId;
      return `<article class="panel"><div class="operator-trip"><div>
        <h3>${row.stops[0].time} · ${direction(row.direction)} · ${escape(row.vehicle)}</h3>
        <p class="subtle small">${escape(row.stops[0].name)} a ${escape(row.stops.at(-1).name)}</p>
        <div class="metrics"><span><b>${row.capacity}</b> capacidad</span><span><b>${row.reserved}</b> reservados</span>
          <span><b>${row.available}</b> disponibles</span><span><b>${row.boarded}</b> embarcados</span></div>
        </div><button class="secondary" data-action="manifest" data-id="${row.id}" aria-expanded="${expanded}">
        ${expanded ? 'Cerrar lista' : 'Ver lista'}</button></div>
        ${expanded ? manifest(row, passengers) : ''}</article>`;
    }).join('') || blank('No hay salidas publicadas para esta fecha.');
  } catch (error) {
    if (request === requestNumber && results.isConnected) results.innerHTML = formError(error.message);
  }
}
function manifest(trip, passengers) {
  const stops = trip.direction === 'ida' ? trip.stops.slice(0, -1) : trip.stops.slice(0, 1);
  return `<section class="manifest" aria-label="Lista de embarque"><p class="feedback" role="status"></p>
    ${stops.map((stop, index) => {
      const group = passengers.filter(person => person.origin === index);
      return `<details class="stop-group" ${group.length <= 6 || group.some(person => !person.code.startsWith('D') || !person.code.includes('-')) ? 'open' : ''}>
        <summary>${stop.time} · ${escape(stop.name)} (${group.length})</summary>
        ${group.map(person => `<div class="passenger"><div><strong>${escape(person.name)}</strong>
          <div class="subtle small">${escape(person.code)} · ${status(person.status)} · ${escape(trip.stops[person.destination].name)}</div></div>
          ${person.status === 'reservado' ? `<button class="secondary" data-action="board" data-code="${escape(person.code)}" aria-label="Marcar embarque de ${escape(person.name)}">Embarcar</button>` : ''}</div>`).join('') || '<p class="subtle small">Sin reservas</p>'}</details>`;
    }).join('')}</section>`;
}
function publishDialog() {
  showDialog('Publicar salida simulada', `<form id="publish" class="stack">
    <div class="publish-grid">
      <label>Fecha<input name="date" type="date" min="${config.today}" value="${operatorDate < config.today ? config.today : operatorDate}" required></label>
      <label>Sentido<select name="direction"><option value="ida">Ida</option><option value="vuelta">Vuelta</option></select></label>
      <label>Vehículo de ejemplo<input name="vehicle" maxlength="45" value="Minibús DEMO-19" required></label>
      <label>Capacidad<input name="capacity" type="number" min="1" max="100" value="19" required></label>
      <label>Tarifa en COP<input name="fare" type="number" min="0" max="1000000" value="6500" required></label>
    </div><div id="publish-times" class="publish-grid"></div>
    <p class="feedback" role="status"></p><button>Publicar salida</button></form>`);
  const form = dialog.querySelector('form');
  const update = () => {
    form.querySelector('#publish-times').innerHTML = config.routes[form.elements.direction.value].map((stop, i) =>
      `<label>${escape(stop)}<input type="time" name="time${i}" required></label>`).join('');
  };
  form.elements.direction.addEventListener('change', update);
  update();
}
async function handleAction(button) {
  const { action, code } = button.dataset;
  const id = Number(button.dataset.id);
  switch (action) {
    case 'close': dialog.close(); break;
    case 'book': bookDialog(id); break;
    case 'lookup': showDialog('Consultar reserva', `<form id="lookup" class="stack">
      <label>Código de reserva<input name="code" required maxlength="20" autocapitalize="characters" autocomplete="off"></label>
      <p class="feedback" role="status"></p><button>Consultar</button></form>`); break;
    case 'ask-cancel': showDialog('¿Cancelar este cupo?', `<div class="stack"><p>El cupo volverá a estar disponible para otro pasajero.</p>
      <div class="section-actions"><button data-action="cancel" data-code="${escape(code)}">Sí, cancelar</button>
      <button class="secondary" data-action="keep" data-code="${escape(code)}">Conservar reserva</button></div>
      <p class="feedback" role="status"></p></div>`); break;
    case 'keep': ticketDialog(await api(`/reservas/${code}`)); break;
    case 'cancel':
      ticketDialog(await api(`/reservas/${code}/cancelar`, {}), 'Reserva cancelada');
      await loadPassenger();
      break;
    case 'publish': publishDialog(); break;
    case 'refresh': await loadOperator(); break;
    case 'manifest':
      openId = openId === id ? undefined : id;
      await loadOperator();
      main.querySelector(`[data-action="manifest"][data-id="${id}"]`)?.focus();
      break;
    case 'board':
      await api(`/reservas/${code}/embarcar`, {});
      await loadOperator();
      const feedback = main.querySelector('.manifest .feedback');
      if (feedback) feedback.textContent = `Embarque registrado para ${code}.`;
      break;
  }
}
document.addEventListener('click', async event => {
  const button = event.target.closest('button[data-action]');
  if (!button || button.disabled) return;
  button.disabled = true;
  try { await handleAction(button); }
  catch (error) {
    const container = dialog.open ? dialog : main.querySelector('.manifest');
    if (container?.querySelector('.feedback')) setFeedback(container, error.message);
  }
  finally { button.disabled = false; }
});
document.addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.target;
  const data = formData(form);
  const button = form.querySelector('button');
  if (button.disabled) return;
  button.disabled = true;
  try {
    if (form.id === 'search') {
      Object.assign(selection, data);
      await loadPassenger();
    }
    if (form.id === 'lookup') {
      const code = data.code.trim().toUpperCase();
      if (!/^[A-Z0-9-]{2,20}$/.test(code)) throw new Error('Escribe un código válido.');
      ticketDialog(await api(`/reservas/${code}`));
    }
    if (form.id === 'book') {
      const { id, origin, destination } = form.dataset;
      const ticket = await api('/reservas', { ...data, id: +id, origin: +origin, destination: +destination });
      ticketDialog(ticket, 'Cupo confirmado');
      await loadPassenger();
    }
    if (form.id === 'publish') {
      await api('/salidas', { ...data, capacity: +data.capacity, fare: +data.fare,
        times: config.routes[data.direction].map((_, i) => data['time' + i]) });
      operatorDate = data.date;
      openId = undefined;
      dialog.close();
      showOperator();
      main.querySelector('#operator-title').textContent = 'Salida publicada · Salidas del día';
    }
  } catch (error) {
    if (form.querySelector('.feedback')) setFeedback(form, error.message);
    if (form.id === 'book') await loadPassenger();
  } finally { button.disabled = false; }
});
function render() {
  if (dialog.open) dialog.close();
  const view = location.hash === '#operador' ? 'operador' : 'pasajero';
  document.querySelectorAll('[data-view]').forEach(link => {
    if (link.dataset.view === view) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  if (view === 'operador') showOperator();
  else showPassenger();
}
try {
  config = await api('/config');
  Object.assign(selection, { date: config.today, origin: config.routes.ida[0], destination: config.routes.ida.at(-1) });
  operatorDate = config.today;
  window.addEventListener('hashchange', render);
  window.addEventListener('focus', () => {
    if (!dialog.open) {
      if (location.hash === '#operador') loadOperator();
      else loadPassenger();
    }
  });
  render();
} catch (error) { main.innerHTML = formError(error.message); }
finally { main.removeAttribute('aria-busy'); }

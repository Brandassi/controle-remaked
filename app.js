const elStatus = document.getElementById('status');
const btnConnect = document.getElementById('btnConnect');
const btnDisconnect = document.getElementById('btnDisconnect');
const btnOn = document.getElementById('btnOn');
const btnOff = document.getElementById('btnOff');
const inputService = document.getElementById('serviceUuid');
const inputChar = document.getElementById('charUuid');
const chkTextMode = document.getElementById('sendTextMode');
const chkSound = document.getElementById('enableSound');
const chkVibration = document.getElementById('enableVibration');
const connectionState = document.getElementById('connectionState');
const deviceName = document.getElementById('deviceName');

let device = null;
let server = null;
let txChar = null;
let _lastConnectedState = false;
let _busy = false;

const DEFAULT_SERVICE = 'FFE0';
const DEFAULT_CHAR = 'FFE1';
let clickSound = null;

function timestamp() {
  return new Date().toLocaleTimeString();
}

function setDocumentState(state) {
  document.body.dataset.state = state;
}

function setBusy(value) {
  _busy = value;
  document.body.dataset.busy = value ? 'true' : 'false';
  btnConnect.disabled = value;
  btnDisconnect.disabled = value;
  btnOn.disabled = value;
  btnOff.disabled = value;
}

function setStatus(message, state = 'disconnected') {
  if (elStatus) elStatus.textContent = `Status: ${message}`;
  if (connectionState) connectionState.textContent = message;
  setDocumentState(state);
}

function setDeviceLabel(text) {
  if (deviceName) deviceName.textContent = text;
}

function log(message) {
  console.log(`[${timestamp()}] ${message}`);
}

function initSound() {
  try {
    clickSound = new Audio('assets/click.wav');
    clickSound.preload = 'auto';
  } catch {
    clickSound = null;
  }
}

function playFeedback() {
  if (chkSound?.checked && clickSound) {
    try {
      clickSound.currentTime = 0;
      clickSound.play().catch(() => {});
    } catch {}
  }

  if (chkVibration?.checked && 'vibrate' in navigator) {
    navigator.vibrate(60);
  }
}

function hexOrDefault(raw, def) {
  if (!raw) return def;
  const cleaned = String(raw).replace(/^0x/i, '').replace(/[^a-fA-F0-9]/g, '').toUpperCase();
  return cleaned.length ? cleaned : def;
}

function uuidFromShort(value) {
  if (typeof value === 'number') return value;
  if (!value || typeof value !== 'string') return value;

  const cleaned = value.replace(/^0x/i, '').replace(/[^a-fA-F0-9]/g, '').toLowerCase();
  if (cleaned.length > 0 && cleaned.length <= 4) return parseInt(cleaned, 16);
  if (cleaned.length === 32) {
    return cleaned.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
  }
  return value.toLowerCase();
}

function getServiceUuid() {
  return uuidFromShort(hexOrDefault(inputService.value.trim(), DEFAULT_SERVICE));
}

function getCharUuid() {
  return uuidFromShort(hexOrDefault(inputChar.value.trim(), DEFAULT_CHAR));
}

async function connect() {
  if (_busy) return;
  setBusy(true);
  playFeedback();

  try {
    setStatus('Procurando dispositivo...', 'connecting');
    setDeviceLabel('Aguardando seleção do dispositivo');
    log('Solicitando dispositivo BLE ao usuário...');

    const serviceUuid = getServiceUuid();
    const charUuid = getCharUuid();
    const filters = [{ namePrefix: 'HC' }, { namePrefix: 'BT' }, { namePrefix: 'BLE' }];

    device = await navigator.bluetooth.requestDevice({
      filters,
      optionalServices: [serviceUuid],
    });

    const name = device.name || device.id;
    log(`Dispositivo selecionado: ${name}`);
    setStatus(`Conectando a ${name}...`, 'connecting');
    setDeviceLabel(name);

    server = await device.gatt.connect();
    const service = await server.getPrimaryService(serviceUuid);
    txChar = await service.getCharacteristic(charUuid);

    try {
      await txChar.startNotifications();
      txChar.addEventListener('characteristicvaluechanged', onNotify);
    } catch (error) {
      log(`Notificações indisponíveis: ${error?.message || error}`);
    }

    device.addEventListener('gattserverdisconnected', onDisconnected);
    _lastConnectedState = true;
    setStatus(`Conectado: ${name}`, 'connected');
    log('Estado de conexão: conectado');
  } catch (err) {
    const message = err?.message || String(err);
    log(`Erro ao conectar: ${message}`);
    setStatus(`Erro: ${message}`, 'error');
    setDeviceLabel('Nenhum dispositivo vinculado');
    device = null;
    server = null;
    txChar = null;
  } finally {
    setBusy(false);
  }
}

function onDisconnected() {
  setStatus('Desconectado', 'disconnected');
  setDeviceLabel('Nenhum dispositivo vinculado');
  log('BLE desconectado (evento)');
  device = null;
  server = null;
  txChar = null;

  if (_lastConnectedState) {
    log('Estado de conexão: desconectado');
    _lastConnectedState = false;
  }
}

function onNotify(event) {
  const value = event?.target?.value;
  let text = '';

  try {
    text = new TextDecoder().decode(value);
  } catch {}

  log(`Recebido: ${text}`);
  if (text.startsWith('ACK:ON')) setStatus('Sistema ligado (ACK)', 'connected');
  else if (text.startsWith('ACK:OFF')) setStatus('Sistema desligado (ACK)', 'connected');
}

async function send(data) {
  if (!txChar) {
    log('Envio cancelado: nenhum dispositivo conectado');
    setStatus('Nenhum dispositivo conectado', 'disconnected');
    return;
  }

  try {
    const payload = new TextEncoder().encode(data);
    await txChar.writeValue(payload);
    log(`Enviado: ${data}`);
  } catch (err) {
    const message = err?.message || String(err);
    log(`Erro ao enviar: ${message}`);
    setStatus(`Erro ao enviar: ${message}`, 'error');
  }
}

btnConnect.addEventListener('click', connect);

btnDisconnect.addEventListener('click', () => {
  playFeedback();
  log('Botão DESCONECTAR clicado');

  if (device?.gatt?.connected) {
    device.gatt.disconnect();
    setStatus('Desconectado (solicitado)', 'disconnected');
    setDeviceLabel('Nenhum dispositivo vinculado');
  } else {
    setStatus('Nenhum dispositivo conectado', 'disconnected');
  }
});

btnOn.addEventListener('click', async () => {
  playFeedback();
  log('Botão LIGAR clicado');
  await send(chkTextMode.checked ? 'LIGAR' : 'a');
});

btnOff.addEventListener('click', async () => {
  playFeedback();
  log('Botão DESLIGAR clicado');
  await send(chkTextMode.checked ? 'DESLIGAR' : 'b');
});

inputService.addEventListener('change', () => {
  inputService.value = hexOrDefault(inputService.value.trim(), DEFAULT_SERVICE);
});

inputChar.addEventListener('change', () => {
  inputChar.value = hexOrDefault(inputChar.value.trim(), DEFAULT_CHAR);
});

inputService.value = DEFAULT_SERVICE;
inputChar.value = DEFAULT_CHAR;
setStatus('Desconectado', 'disconnected');
setDeviceLabel('Nenhum dispositivo vinculado');
initSound();

setInterval(() => {
  try {
    const isConnected = !!(device && device.gatt && device.gatt.connected);
    if (isConnected !== _lastConnectedState) {
      _lastConnectedState = isConnected;
      log(`Mudança de conexão: ${isConnected ? 'conectado' : 'desconectado'}`);
      setStatus(isConnected ? 'Conectado' : 'Desconectado', isConnected ? 'connected' : 'disconnected');
      if (!isConnected) setDeviceLabel('Nenhum dispositivo vinculado');
    }
  } catch {}
}, 2000);

if (!navigator.bluetooth) {
  setStatus('Seu navegador não suporta Web Bluetooth. Use Chrome/Edge no Android com HTTPS.', 'error');
  setDeviceLabel('Web Bluetooth indisponível');
  log('Web Bluetooth API não disponível.');
} else {
  log('Web Bluetooth disponível.');
}

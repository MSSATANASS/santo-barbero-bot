/**
 * 🤖 WhatsApp Business Bot INTELIGENTE - SANTO BARBERO 💈
 * Con: IA avanzada, memoria de conversación, detección de intención
 */

const { default: makeWASocket, DisconnectReason, useMultiFileAuthState } = require('@whiskeysockets/baileys');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const QRCode = require('qrcode');
const express = require('express');
const pino = require('pino');
const fs = require('fs');
const path = require('path');

// Ruta de la imagen del local
const LOCAL_IMAGE_PATH = path.join(__dirname, 'images', 'local.jpg');

// ═══════════════════════════════════════════════════════════════
// ⚙️ CONFIGURACIÓN
// ═══════════════════════════════════════════════════════════════

const config = {
    businessName: "Santo Barbero",
    slogan: "Donde el estilo se encuentra con la tradición",
    phone: "+52 999 223 5292",
    address: "Mérida, Yucatán", // Actualiza con tu dirección exacta
    geminiApiKey: "AIzaSyCCnVi0ZW4oe_9_RVDUtXwe39Tcsrm1Txk",

    catalog: [
        { id: 1, name: "Corte Clásico", description: "Corte para niño o adulto con tijera y máquina", price: 150, duration: "30 min", popular: true },
        { id: 2, name: "Afeitado de Barba", description: "Afeitado completo con navaja y productos premium", price: 70, duration: "15 min", popular: false },
        { id: 3, name: "Arreglo de Barba", description: "Delineado y perfilado profesional de barba", price: 120, duration: "20 min", popular: true },
        { id: 4, name: "Corte + Barba", description: "Combo: corte de cabello + arreglo de barba", price: 250, duration: "45 min", popular: true },
        { id: 5, name: "Experiencia VIP", description: "Corte + Barba + Tratamiento + Bebida + Toalla caliente", price: 550, duration: "1 hora", popular: true }
    ],

    schedule: {
        lunes: { open: "10:00", close: "20:00" },
        martes: { open: "10:00", close: "20:00" },
        miercoles: { open: "10:00", close: "20:00" },
        jueves: { open: "10:00", close: "20:00" },
        viernes: { open: "10:00", close: "20:00" },
        sabado: { open: "09:00", close: "18:00" },
        domingo: null // Cerrado
    },

    promos: [
        { name: "Martes de Barba", description: "Arreglo de barba a mitad de precio", day: "martes", discount: "50%" },
        { name: "Combo Amigos", description: "Trae a un amigo y ambos reciben 20% de descuento", discount: "20%" },
        { name: "Primera Visita", description: "10% de descuento en tu primer corte", discount: "10%", forNewClients: true }
    ],

    reminderDays: 7,  // Recordatorios cada 7 días (sutiles)
    reminderHour: 11,  // 11 AM
};

// ═══════════════════════════════════════════════════════════════
// 💾 BASE DE DATOS MEJORADA
// ═══════════════════════════════════════════════════════════════

const DB_FILE = './clientes.json';
const CONVERSATIONS_FILE = './conversaciones.json';

function loadData(file) {
    try {
        if (fs.existsSync(file)) {
            return JSON.parse(fs.readFileSync(file, 'utf8'));
        }
    } catch (e) {
        console.log(`📁 Creando: ${file}`);
    }
    return {};
}

function saveData(file, data) {
    fs.writeFileSync(file, JSON.stringify(data, null, 2));
}

// Historial de conversaciones para contexto
function getConversationHistory(jid) {
    const convos = loadData(CONVERSATIONS_FILE);
    return convos[jid]?.messages || [];
}

function addToConversation(jid, role, content) {
    const convos = loadData(CONVERSATIONS_FILE);
    if (!convos[jid]) {
        convos[jid] = { messages: [], lastUpdate: new Date().toISOString() };
    }

    convos[jid].messages.push({ role, content, timestamp: new Date().toISOString() });

    // Mantener solo últimos 10 mensajes para no saturar
    if (convos[jid].messages.length > 10) {
        convos[jid].messages = convos[jid].messages.slice(-10);
    }

    convos[jid].lastUpdate = new Date().toISOString();
    saveData(CONVERSATIONS_FILE, convos);
}

function clearConversation(jid) {
    const convos = loadData(CONVERSATIONS_FILE);
    if (convos[jid]) {
        convos[jid].messages = [];
        saveData(CONVERSATIONS_FILE, convos);
    }
}

// Clientes
function loadClients() { return loadData(DB_FILE); }
function saveClients(clients) { saveData(DB_FILE, clients); }

function getOrCreateClient(jid, name) {
    const clients = loadClients();
    const isNew = !clients[jid];

    if (isNew) {
        clients[jid] = {
            name: name,
            firstContact: new Date().toISOString(),
            visitCount: 0,
            preferredServices: [],
            notes: "",
            reminderEnabled: true
        };
    }

    clients[jid].name = name || clients[jid].name;
    clients[jid].lastContact = new Date().toISOString();
    clients[jid].messageCount = (clients[jid].messageCount || 0) + 1;

    saveClients(clients);
    return { client: clients[jid], isNew };
}

function updateClientPreference(jid, service) {
    const clients = loadClients();
    if (clients[jid]) {
        if (!clients[jid].preferredServices.includes(service)) {
            clients[jid].preferredServices.push(service);
        }
        saveClients(clients);
    }
}

// ═══════════════════════════════════════════════════════════════
// 🌐 SERVIDOR WEB
// ═══════════════════════════════════════════════════════════════

const app = express();
const PORT = process.env.PORT || 3000;
let currentQR = null;
let isConnected = false;
let sock = null;

app.get('/', (req, res) => {
    const clients = loadClients();
    const clientCount = Object.keys(clients).length;

    res.send(`
    <!DOCTYPE html>
    <html lang="es">
    <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>Santo Barbero 💈 - WhatsApp Bot</title>
        <style>
            * { margin: 0; padding: 0; box-sizing: border-box; }
            body {
                font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
                background: linear-gradient(135deg, #1a1a2e 0%, #16213e 50%, #0f3460 100%);
                min-height: 100vh;
                display: flex;
                justify-content: center;
                align-items: center;
                color: white;
            }
            .container {
                text-align: center;
                padding: 40px;
                background: rgba(255,255,255,0.1);
                border-radius: 20px;
                backdrop-filter: blur(10px);
                box-shadow: 0 8px 32px rgba(0,0,0,0.3);
                max-width: 500px;
            }
            .logo { font-size: 4rem; margin-bottom: 10px; }
            h1 { font-size: 2.5rem; margin-bottom: 10px; background: linear-gradient(90deg, #e94560, #ff6b6b); -webkit-background-clip: text; -webkit-text-fill-color: transparent; }
            .subtitle { color: #ccc; margin-bottom: 30px; }
            #qr-container { background: white; padding: 20px; border-radius: 15px; display: inline-block; margin: 20px 0; }
            #qr-container img { max-width: 300px; }
            .status { padding: 15px 30px; border-radius: 50px; font-weight: bold; margin-top: 20px; }
            .status.connected { background: #28a745; color: #fff; }
            .status.waiting { background: #ffc107; color: #000; }
            .stats { margin-top: 20px; background: rgba(255,255,255,0.1); padding: 15px; border-radius: 10px; text-align: left; }
            .stats h3 { color: #e94560; margin-bottom: 10px; text-align: center; }
            .stat-item { display: flex; justify-content: space-between; margin: 8px 0; }
            .refresh-btn { margin-top: 20px; padding: 10px 30px; background: #e94560; border: none; border-radius: 25px; color: white; font-size: 1rem; cursor: pointer; }
        </style>
    </head>
    <body>
        <div class="container">
            <div class="logo">💈</div>
            <h1>Santo Barbero</h1>
            <p class="subtitle">Bot Inteligente con IA</p>
            
            <div id="qr-container">
                ${currentQR
            ? `<img src="${currentQR}" alt="QR Code">`
            : isConnected
                ? '<p style="color: green; font-size: 4rem;">✅</p><p style="color: #333;">¡Conectado!</p>'
                : '<p style="color: #666;">Generando QR...</p><p style="font-size: 3rem;">⏳</p>'
        }
            </div>
            
            <div class="status ${isConnected ? 'connected' : 'waiting'}">
                ${isConnected ? '✅ Bot Conectado y Funcionando' : '📱 Esperando escaneo del QR'}
            </div>
            
            ${isConnected ? `
            <div class="stats">
                <h3>📊 Estadísticas</h3>
                <div class="stat-item"><span>👥 Clientes:</span><strong>${clientCount}</strong></div>
                <div class="stat-item"><span>🧠 IA:</span><strong>Gemini 1.5 Flash</strong></div>
                <div class="stat-item"><span>📅 Recordatorios:</span><strong>Cada ${config.reminderDays} días</strong></div>
                <div class="stat-item"><span>💬 Memoria:</span><strong>Últimos 10 mensajes</strong></div>
            </div>
            ` : ''}
            
            <button class="refresh-btn" onclick="location.reload()">🔄 Actualizar</button>
        </div>
        <script>${!isConnected ? 'setTimeout(() => location.reload(), 5000);' : 'setTimeout(() => location.reload(), 60000);'}</script>
    </body>
    </html>
    `);
});

app.get('/api/clientes', (req, res) => res.json(loadClients()));
app.get('/api/stats', (req, res) => {
    const clients = loadClients();
    res.json({
        totalClients: Object.keys(clients).length,
        connected: isConnected,
        uptime: process.uptime()
    });
});

app.listen(PORT, () => console.log(`\n🌐 Panel: http://localhost:${PORT}`));

// ═══════════════════════════════════════════════════════════════
// 🧠 IA AVANZADA CON GOOGLE GEMINI
// ═══════════════════════════════════════════════════════════════

const genAI = new GoogleGenerativeAI(config.geminiApiKey);
const model = genAI.getGenerativeModel({ model: "gemini-1.5-flash" });

function getCurrentDayInfo() {
    const days = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
    const now = new Date();
    const dayName = days[now.getDay()];
    const hour = now.getHours();
    const schedule = config.schedule[dayName];

    let status = "cerrado";
    if (schedule) {
        const [openH] = schedule.open.split(':').map(Number);
        const [closeH] = schedule.close.split(':').map(Number);
        if (hour >= openH && hour < closeH) {
            status = "abierto";
        }
    }

    // Buscar promoción del día
    const todayPromo = config.promos.find(p => p.day === dayName);

    return { dayName, hour, status, todayPromo, schedule };
}

function buildSystemPrompt(clientData, isNew) {
    const dayInfo = getCurrentDayInfo();
    const popularServices = config.catalog.filter(s => s.popular).map(s => s.name).join(', ');

    return `
Eres "Santito", el asistente virtual de ${config.businessName} 💈, una barbería premium en ${config.address}.

🎯 TU PERSONALIDAD:
- Eres amigable, entusiasta y profesional
- Usas un tono casual pero respetuoso (puedes tutear)
- Eres experto en cortes de cabello y barbería
- Te emociona ayudar a los clientes a verse bien
- Usas emojis moderadamente (💈 ✂️ 🔥 👊 😎)

📋 INFORMACIÓN DEL NEGOCIO:
- Nombre: ${config.businessName}
- Slogan: "${config.slogan}"
- Teléfono: ${config.phone}
- Ubicación: ${config.address}

📅 HORARIOS:
- Lunes a Viernes: 10:00 AM - 8:00 PM
- Sábados: 9:00 AM - 6:00 PM  
- Domingos: Cerrado
- AHORA MISMO: Es ${dayInfo.dayName} y estamos ${dayInfo.status}

💈 SERVICIOS Y PRECIOS:
${config.catalog.map(s => `- ${s.name}: $${s.price} MXN (${s.duration}) ${s.popular ? '⭐ POPULAR' : ''}`).join('\n')}

🎁 PROMOCIONES ACTUALES:
${config.promos.map(p => `- ${p.name}: ${p.description} (${p.discount} desc.)`).join('\n')}
${dayInfo.todayPromo ? `\n🔥 HOY: ${dayInfo.todayPromo.name} - ${dayInfo.todayPromo.description}` : ''}

👤 INFORMACIÓN DEL CLIENTE:
- Nombre: ${clientData.name}
- Es cliente: ${isNew ? 'NUEVO (primera vez que escribe)' : 'RECURRENTE'}
- Veces que ha escrito: ${clientData.messageCount || 1}
- Servicios preferidos: ${clientData.preferredServices?.length > 0 ? clientData.preferredServices.join(', ') : 'Aún no conocemos sus preferencias'}

📌 REGLAS IMPORTANTES:
1. Respuestas CORTAS (máximo 3-4 oraciones). No hagas listas largas a menos que te pidan específicamente.
2. Si preguntan por precios, da el precio exacto del catálogo.
3. Si es cliente NUEVO, dale la bienvenida especial y menciona el 10% de descuento en primera visita.
4. Siempre intenta llevar la conversación hacia agendar una cita.
5. Si mencionan un servicio específico, recuérdalo para futuras conversaciones.
6. Si preguntan algo que no sabes, sugiere que llamen o visiten.
7. NUNCA inventes información que no está en este contexto.
8. Si es ${dayInfo.dayName === 'martes' ? 'MARTES - Promueve el Martes de Barba!' : 'miércoles o jueves - Buen momento para agendar fin de semana'}
9. Responde en español mexicano natural (puedes usar expresiones como "chido", "órale", "va que va")
`;
}

async function getIntelligentResponse(message, clientData, isNew, jid) {
    try {
        const history = getConversationHistory(jid);
        const systemPrompt = buildSystemPrompt(clientData, isNew);

        // Construir el historial para la IA
        let conversationContext = "";
        if (history.length > 0) {
            conversationContext = "\n\n📜 HISTORIAL RECIENTE DE ESTA CONVERSACIÓN:\n";
            history.slice(-6).forEach(msg => {
                conversationContext += `${msg.role === 'user' ? 'Cliente' : 'Tú'}: ${msg.content}\n`;
            });
        }

        const prompt = `${systemPrompt}${conversationContext}

El cliente "${clientData.name}" dice ahora: "${message}"

Responde de forma natural, breve y útil:`;

        const result = await model.generateContent(prompt);
        const response = result.response.text();

        // Guardar en historial
        addToConversation(jid, 'user', message);
        addToConversation(jid, 'assistant', response);

        return response;
    } catch (error) {
        console.error('❌ Error Gemini:', error.message);
        return null;
    }
}

// ═══════════════════════════════════════════════════════════════
// 📝 MENSAJES RÁPIDOS (para comandos específicos)
// ═══════════════════════════════════════════════════════════════

function getQuickMenu(name) {
    return `¡Qué onda ${name}! 👊💈

Soy *Santito*, tu asistente de *Santo Barbero*.

¿Qué te interesa?
*1.* Ver servicios y precios ✂️
*2.* Horarios 🕐
*3.* Agendar cita 📅
*4.* Promociones 🎁
*5.* Ubicación 📍

O simplemente pregúntame lo que necesites 😎`;
}

function getServicesQuick() {
    let text = `✂️ *SERVICIOS SANTO BARBERO*\n\n`;
    config.catalog.forEach(s => {
        text += `${s.popular ? '⭐' : '•'} *${s.name}*: $${s.price} MXN\n`;
    });
    text += `\n💈 ¿Cuál te late? Escribe *3* para agendar`;
    return text;
}

function getScheduleQuick() {
    const dayInfo = getCurrentDayInfo();
    return `🕐 *HORARIOS*

📅 Lun-Vie: 10:00 AM - 8:00 PM
📅 Sábados: 9:00 AM - 6:00 PM
📅 Domingos: Cerrado

${dayInfo.status === 'abierto' ? '🟢 *Ahorita estamos ABIERTOS*' : '🔴 *Ahorita estamos CERRADOS*'}

¿Agendamos tu cita? Escribe *3* 💈`;
}

function getPromosQuick() {
    const dayInfo = getCurrentDayInfo();
    let text = `🎁 *PROMOCIONES*\n\n`;
    config.promos.forEach(p => {
        text += `🔥 *${p.name}*\n   ${p.description}\n   Descuento: ${p.discount}\n\n`;
    });
    if (dayInfo.todayPromo) {
        text += `⚡ *HOY APLICA:* ${dayInfo.todayPromo.name}!`;
    }
    return text;
}

function getAppointmentQuick(name) {
    return `📅 *AGENDAR CITA*

¡Órale ${name}! Para apartarte escríbeme:

📝 Tu nombre completo
📆 Día y hora que prefieras
✂️ Qué servicio quieres

Ejemplo: "Quiero un Corte + Barba el sábado a las 3pm"

O si prefieres, llama directo: ${config.phone} 📞`;
}

// ═══════════════════════════════════════════════════════════════
// 📅 RECORDATORIOS
// ═══════════════════════════════════════════════════════════════

async function sendReminders() {
    if (!sock || !isConnected) return 0;

    const clients = loadClients();
    const now = new Date();
    let count = 0;

    for (const [jid, client] of Object.entries(clients)) {
        if (!client.reminderEnabled) continue;

        const lastContact = new Date(client.lastContact);
        const days = Math.floor((now - lastContact) / (1000 * 60 * 60 * 24));

        if (days >= config.reminderDays) {
            try {
                // Mensajes sutiles y amigables (no spam)
                const messages = [
                    `Hola ${client.name} 👋 Espero que estés bien. Si necesitas un corte, aquí andamos para cuando gustes. ¡Buen día! 💈`,
                    `¡Hola ${client.name}! Solo pasaba a saludar. Cuando quieras refrescar tu estilo, ya sabes dónde estamos 😊✂️`,
                    `Hey ${client.name}, ¿cómo va todo? Aquí en Santo Barbero siempre listos para atenderte. ¡Que tengas excelente semana! 💈`
                ];
                const msg = messages[Math.floor(Math.random() * messages.length)];

                await sock.sendMessage(jid, { text: msg });
                clients[jid].lastContact = now.toISOString();
                clients[jid].lastReminder = now.toISOString();
                count++;
                // Esperar 5 segundos entre mensajes para evitar parecer spam
                await new Promise(r => setTimeout(r, 5000));
            } catch (e) {
                console.error(`❌ Error recordatorio ${jid}:`, e.message);
            }
        }
    }

    saveClients(clients);
    return count;
}

function scheduleReminders() {
    setInterval(async () => {
        const hour = new Date().getHours();
        if (hour === config.reminderHour) {
            console.log('🔔 Enviando recordatorios...');
            const count = await sendReminders();
            console.log(`📤 ${count} recordatorios enviados`);
        }
    }, 60 * 60 * 1000);
}

// ═══════════════════════════════════════════════════════════════
// 🤖 BOT PRINCIPAL
// ═══════════════════════════════════════════════════════════════

async function startBot() {
    const { state, saveCreds } = await useMultiFileAuthState('./session');

    sock = makeWASocket({
        auth: state,
        printQRInTerminal: false,
        logger: pino({ level: 'silent' })
    });

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update) => {
        const { connection, lastDisconnect, qr } = update;

        if (qr) {
            console.log('\n📱 Escanea el QR en:', `http://localhost:${PORT}`);
            currentQR = await QRCode.toDataURL(qr);
            isConnected = false;
        }

        if (connection === 'close') {
            const shouldReconnect = lastDisconnect?.error?.output?.statusCode !== DisconnectReason.loggedOut;
            console.log('❌ Desconectado. Reconectando:', shouldReconnect);
            if (shouldReconnect) setTimeout(() => startBot(), 5000);
        } else if (connection === 'open') {
            isConnected = true;
            currentQR = null;
            console.log('\n╔════════════════════════════════════════════╗');
            console.log('║  ✅ SANTO BARBERO BOT INTELIGENTE 💈🧠      ║');
            console.log('╚════════════════════════════════════════════╝\n');
            scheduleReminders();
        }
    });

    sock.ev.on('messages.upsert', async ({ messages }) => {
        const msg = messages[0];
        if (!msg.message || msg.key.fromMe) return;

        const jid = msg.key.remoteJid;
        const text = msg.message.conversation || msg.message.extendedTextMessage?.text || '';
        const name = msg.pushName || 'Amigo';

        if (!text.trim()) return;

        console.log(`📨 [${new Date().toLocaleTimeString()}] ${name}: ${text}`);

        const { client, isNew } = getOrCreateClient(jid, name);
        const lower = text.toLowerCase().trim();

        let response = '';

        // Comandos rápidos (números del menú)
        if (lower === '1' || lower === 'servicios' || lower === 'precios') {
            response = getServicesQuick();
        }
        else if (lower === '2' || lower === 'horarios' || lower === 'horario') {
            response = getScheduleQuick();
        }
        else if (lower === '3' || lower === 'cita' || lower === 'agendar' || lower === 'reservar') {
            response = getAppointmentQuick(name);
        }
        else if (lower === '4' || lower === 'promociones' || lower === 'promos' || lower === 'ofertas') {
            response = getPromosQuick();
        }
        else if (lower === '5' || lower === 'ubicacion' || lower === 'direccion' || lower === 'donde' || lower === 'foto' || lower === 'local') {
            // Enviar foto del local + ubicación
            response = `📍 *UBICACIÓN*\n\n${config.businessName}\n${config.address}\n\n📞 ${config.phone}\n\n¡Te esperamos! 💈`;

            // Enviar imagen del local si existe
            if (fs.existsSync(LOCAL_IMAGE_PATH)) {
                try {
                    await sock.sendMessage(jid, {
                        image: fs.readFileSync(LOCAL_IMAGE_PATH),
                        caption: '📍 Así es nuestro local. ¡Te esperamos! 💈'
                    });
                } catch (imgErr) {
                    console.error('Error enviando imagen:', imgErr.message);
                }
            }
        }
        else if (lower === 'menu' || lower === 'menú' || lower === 'inicio' || lower === '0') {
            response = getQuickMenu(name);
        }
        else if (lower === 'hola' || lower === 'buenas' || lower === 'hey' || lower === 'ola') {
            // Saludo simple -> usar IA para responder naturalmente
            response = await getIntelligentResponse(text, client, isNew, jid);
        }
        else if (lower === 'no recordar' || lower === 'no recordatorios') {
            const clients = loadClients();
            if (clients[jid]) {
                clients[jid].reminderEnabled = false;
                saveClients(clients);
            }
            response = `✅ Listo ${name}, desactivé los recordatorios. Si cambias de opinión, escribe "recordar" 👊`;
        }
        else if (lower === 'recordar' || lower === 'recordatorios si') {
            const clients = loadClients();
            if (clients[jid]) {
                clients[jid].reminderEnabled = true;
                saveClients(clients);
            }
            response = `✅ ¡Perfecto ${name}! Te avisaré cada ${config.reminderDays} días 💈`;
        }
        else if (lower === 'limpiar' || lower === 'reiniciar' || lower === 'nueva conversacion') {
            clearConversation(jid);
            response = `🔄 ¡Listo! Conversación reiniciada. ¿En qué te ayudo? 💈`;
        }
        else {
            // Todo lo demás -> IA inteligente con contexto
            response = await getIntelligentResponse(text, client, isNew, jid);

            if (!response) {
                response = `¡Ey ${name}! 😅 No entendí bien. Escribe *menu* para ver las opciones o pregúntame de nuevo 💈`;
            }
        }

        // Detectar si mencionó algún servicio para guardar preferencia
        config.catalog.forEach(service => {
            if (lower.includes(service.name.toLowerCase())) {
                updateClientPreference(jid, service.name);
            }
        });

        await sock.sendMessage(jid, { text: response });
        console.log(`📤 Respuesta enviada a ${name}`);
    });
}

// ═══════════════════════════════════════════════════════════════
// 🚀 INICIAR
// ═══════════════════════════════════════════════════════════════

console.log('╔════════════════════════════════════════════╗');
console.log('║  💈 SANTO BARBERO - BOT INTELIGENTE 🧠     ║');
console.log('║  Con memoria, IA avanzada y personalidad  ║');
console.log('╚════════════════════════════════════════════╝');

startBot();

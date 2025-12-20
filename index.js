/**
 * 🤖 WhatsApp Business Bot - SANTO BARBERO 💈
 * Con: Recordatorios, Base de datos de clientes, Foto del local, Promociones
 */

const { default: makeWASocket, DisconnectReason, useMultiFileAuthState } = require('@whiskeysockets/baileys');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const QRCode = require('qrcode');
const express = require('express');
const pino = require('pino');
const fs = require('fs');
const path = require('path');

// ═══════════════════════════════════════════════════════════════
// ⚙️ CONFIGURACIÓN
// ═══════════════════════════════════════════════════════════════

const config = {
    businessName: "Santo Barbero 💈",
    phone: "+52 999 223 5292",
    geminiApiKey: "AIzaSyCCnVi0ZW4oe_9_RVDUtXwe39Tcsrm1Txk",

    // Imagen del local (URL pública)
    localImage: "https://i.imgur.com/placeholder.jpg", // Cambiar por tu imagen

    catalog: [
        { name: "✂️ Corte Clásico", description: "Corte tradicional con tijera y máquina", price: "$150 MXN" },
        { name: "✂️ Corte con Diseño", description: "Corte personalizado con diseños", price: "$180 MXN" },
        { name: "🧔 Arreglo de Barba", description: "Perfilado y arreglo con navaja", price: "$100 MXN" },
        { name: "💈 Corte + Barba", description: "Combo completo", price: "$220 MXN" },
        { name: "🧴 Tratamiento Capilar", description: "Hidratación y masaje", price: "$200 MXN" },
        { name: "👦 Corte Infantil", description: "Menores de 12 años", price: "$120 MXN" },
        { name: "⭐ Experiencia VIP", description: "Todo incluido + Bebida", price: "$350 MXN" }
    ],

    schedule: `📅 Lunes a Viernes: 10:00 AM - 8:00 PM
📅 Sábados: 9:00 AM - 6:00 PM
📅 Domingos: Cerrado`,

    // Configuración de recordatorios
    reminderDays: 3, // Cada cuántos días enviar recordatorio
    reminderHour: 11, // Hora del día para enviar (11 AM)
};

// ═══════════════════════════════════════════════════════════════
// 💾 BASE DE DATOS DE CLIENTES (JSON simple)
// ═══════════════════════════════════════════════════════════════

const DB_FILE = './clientes.json';

function loadClients() {
    try {
        if (fs.existsSync(DB_FILE)) {
            return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
        }
    } catch (e) {
        console.log('📁 Creando nueva base de datos de clientes');
    }
    return {};
}

function saveClients(clients) {
    fs.writeFileSync(DB_FILE, JSON.stringify(clients, null, 2));
}

function registerClient(jid, name) {
    const clients = loadClients();
    const isNew = !clients[jid];

    clients[jid] = {
        name: name || 'Cliente',
        firstContact: clients[jid]?.firstContact || new Date().toISOString(),
        lastContact: new Date().toISOString(),
        messageCount: (clients[jid]?.messageCount || 0) + 1,
        reminderEnabled: true
    };

    saveClients(clients);
    return isNew;
}

function getClientStats() {
    const clients = loadClients();
    return {
        total: Object.keys(clients).length,
        clients: clients
    };
}

// ═══════════════════════════════════════════════════════════════
// 🌐 SERVIDOR WEB PARA QR Y ADMIN
// ═══════════════════════════════════════════════════════════════

const app = express();
const PORT = process.env.PORT || 3000;
let currentQR = null;
let isConnected = false;
let sock = null;

app.get('/', (req, res) => {
    const stats = getClientStats();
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
            h1 { 
                font-size: 2.5rem; 
                margin-bottom: 10px;
                background: linear-gradient(90deg, #e94560, #ff6b6b);
                -webkit-background-clip: text;
                -webkit-text-fill-color: transparent;
            }
            .subtitle { color: #ccc; margin-bottom: 30px; }
            #qr-container {
                background: white;
                padding: 20px;
                border-radius: 15px;
                display: inline-block;
                margin: 20px 0;
            }
            #qr-container img { max-width: 300px; }
            .status { padding: 15px 30px; border-radius: 50px; font-weight: bold; margin-top: 20px; }
            .status.waiting { background: #ffc107; color: #000; }
            .status.connected { background: #28a745; color: #fff; }
            .stats { margin-top: 20px; background: rgba(255,255,255,0.1); padding: 15px; border-radius: 10px; }
            .stats h3 { color: #e94560; margin-bottom: 10px; }
            .refresh-btn { margin-top: 20px; padding: 10px 30px; background: #e94560; border: none; border-radius: 25px; color: white; font-size: 1rem; cursor: pointer; }
        </style>
    </head>
    <body>
        <div class="container">
            <div class="logo">💈</div>
            <h1>Santo Barbero</h1>
            <p class="subtitle">WhatsApp Business Bot</p>
            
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
                <p>👥 Total clientes: <strong>${stats.total}</strong></p>
                <p>🕐 Recordatorios: Cada ${config.reminderDays} días</p>
            </div>
            ` : ''}
            
            <button class="refresh-btn" onclick="location.reload()">🔄 Actualizar</button>
        </div>
        <script>${!isConnected ? 'setTimeout(() => location.reload(), 5000);' : 'setTimeout(() => location.reload(), 30000);'}</script>
    </body>
    </html>
    `);
});

// API para ver clientes
app.get('/api/clientes', (req, res) => {
    res.json(getClientStats());
});

// API para enviar recordatorio manual
app.get('/api/recordatorio', async (req, res) => {
    if (!sock || !isConnected) {
        return res.json({ error: 'Bot no conectado' });
    }
    const count = await sendReminders();
    res.json({ success: true, sent: count });
});

app.listen(PORT, () => {
    console.log(`\n🌐 Panel admin: http://localhost:${PORT}`);
});

// ═══════════════════════════════════════════════════════════════
// 🧠 GOOGLE GEMINI AI
// ═══════════════════════════════════════════════════════════════

const genAI = new GoogleGenerativeAI(config.geminiApiKey);
const model = genAI.getGenerativeModel({ model: "gemini-1.5-flash" });

const businessContext = `
Eres el asistente virtual de "${config.businessName}", una barbería con estilo único.

SERVICIOS Y PRECIOS:
${config.catalog.map(s => `- ${s.name}: ${s.description} - ${s.price}`).join('\n')}

HORARIOS:
${config.schedule}

TELÉFONO: ${config.phone}

REGLAS:
1. Responde en español, amable y profesional
2. Respuestas cortas (2-3 oraciones máximo)
3. Usa emojis como 💈 ✂️ 
4. Promociona agendar citas
5. Sé entusiasta sobre los servicios
`;

async function getAIResponse(message, name) {
    try {
        const prompt = `${businessContext}\n\nCliente "${name}" dice: "${message}"\n\nResponde:`;
        const result = await model.generateContent(prompt);
        return result.response.text();
    } catch (error) {
        console.error('❌ Error Gemini:', error.message);
        return null;
    }
}

// ═══════════════════════════════════════════════════════════════
// 📝 MENSAJES
// ═══════════════════════════════════════════════════════════════

function getWelcomeMessage(name) {
    return `¡Hola ${name}! 👋

🎉 *¡Bienvenido a ${config.businessName}!* ✂️

Es un placer tenerte aquí. Somos una barbería con estilo único donde cada corte es una obra de arte.

*1️⃣* Ver servicios y precios
*2️⃣* Horarios de atención  
*3️⃣* Agendar cita
*0️⃣* Repetir menú

💈 ¡Esperamos verte pronto!`;
}

function getMenu(name) {
    return `¡Hola ${name}! 👋

*${config.businessName}* ✂️

*1️⃣* Ver servicios y precios
*2️⃣* Horarios de atención  
*3️⃣* Agendar cita
*0️⃣* Repetir menú

¿En qué te ayudo? 💈`;
}

function getServices() {
    let text = `✂️ *SERVICIOS Y PRECIOS*\n\n`;
    config.catalog.forEach((s, i) => {
        text += `*${i + 1}. ${s.name}*\n   ${s.description}\n   💰 ${s.price}\n\n`;
    });
    text += `━━━━━━━━━━━━━━━━━\n¿Te interesa alguno? Escribe *3* para agendar 📅`;
    return text;
}

function getSchedule() {
    return `🕐 *HORARIOS*\n\n${config.schedule}\n\n📍 ¡Te esperamos en Santo Barbero!\n\nEscribe *3* para agendar tu cita 📅`;
}

function getAppointment(name) {
    return `📅 *AGENDAR CITA*\n\nHola ${name}, para tu cita envíanos:\n\n📝 Tu nombre\n📆 Día y hora preferida\n✂️ Servicio que deseas\n\n📞 O llama al: ${config.phone}\n\n¡Te esperamos! 💈`;
}

function getReminderMessage(name) {
    const messages = [
        `¡Hola ${name}! 👋💈\n\n¿Ya te toca un corte? En *Santo Barbero* te esperamos con los mejores estilos.\n\n✂️ Escribe *menu* para ver nuestros servicios\n📅 Escribe *3* para agendar cita\n\n¡Te esperamos! 🔥`,

        `¡Hey ${name}! 💈\n\n¿Cómo va ese estilo? En *Santo Barbero* mantenemos tu look siempre on point.\n\n🗓️ ¿Agendamos tu próxima cita?\nEscribe *3* para reservar\n\n¡Nos vemos pronto! ✂️`,

        `¡Qué onda ${name}! 👊💈\n\nHace tiempo que no te vemos por *Santo Barbero*. ¿Todo bien?\n\n✨ Tenemos promociones especiales\n📅 Escribe *3* para agendar\n\n¡Te esperamos, crack! 🔥`
    ];
    return messages[Math.floor(Math.random() * messages.length)];
}

// ═══════════════════════════════════════════════════════════════
// 📅 SISTEMA DE RECORDATORIOS
// ═══════════════════════════════════════════════════════════════

async function sendReminders() {
    if (!sock || !isConnected) return 0;

    const clients = loadClients();
    const now = new Date();
    let sentCount = 0;

    for (const [jid, client] of Object.entries(clients)) {
        if (!client.reminderEnabled) continue;

        const lastContact = new Date(client.lastContact);
        const daysSince = Math.floor((now - lastContact) / (1000 * 60 * 60 * 24));

        if (daysSince >= config.reminderDays) {
            try {
                const message = getReminderMessage(client.name);
                await sock.sendMessage(jid, { text: message });
                console.log(`📤 Recordatorio enviado a ${client.name}`);

                // Actualizar última fecha de contacto para no spamear
                clients[jid].lastContact = now.toISOString();
                sentCount++;

                // Esperar 2 segundos entre mensajes para no ser bloqueado
                await new Promise(resolve => setTimeout(resolve, 2000));
            } catch (error) {
                console.error(`❌ Error enviando a ${jid}:`, error.message);
            }
        }
    }

    saveClients(clients);
    return sentCount;
}

// Programar recordatorios automáticos
function scheduleReminders() {
    // Verificar cada hora si es hora de enviar recordatorios
    setInterval(async () => {
        const now = new Date();
        if (now.getHours() === config.reminderHour) {
            console.log('🔔 Ejecutando recordatorios programados...');
            const count = await sendReminders();
            console.log(`📤 ${count} recordatorios enviados`);
        }
    }, 60 * 60 * 1000); // Cada hora

    console.log(`⏰ Recordatorios programados para las ${config.reminderHour}:00 hrs`);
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
            console.log('❌ Conexión cerrada. Reconectando:', shouldReconnect);
            if (shouldReconnect) {
                setTimeout(() => startBot(), 5000);
            }
        } else if (connection === 'open') {
            isConnected = true;
            currentQR = null;
            console.log('\n╔════════════════════════════════════════╗');
            console.log('║  ✅ SANTO BARBERO BOT CONECTADO 💈     ║');
            console.log('╚════════════════════════════════════════╝\n');

            // Iniciar sistema de recordatorios
            scheduleReminders();
        }
    });

    sock.ev.on('messages.upsert', async ({ messages }) => {
        const msg = messages[0];

        if (!msg.message || msg.key.fromMe) return;

        const from = msg.key.remoteJid;
        const text = msg.message.conversation || msg.message.extendedTextMessage?.text || '';
        const name = msg.pushName || 'Cliente';

        console.log(`📨 [${new Date().toLocaleTimeString()}] ${name}: ${text}`);

        // Registrar cliente y verificar si es nuevo
        const isNewClient = registerClient(from, name);

        const lowerText = text.toLowerCase().trim();
        let response = '';

        // Si es cliente nuevo, enviar bienvenida especial
        if (isNewClient) {
            response = getWelcomeMessage(name);
            await sock.sendMessage(from, { text: response });
            console.log(`🆕 Nuevo cliente registrado: ${name}`);

            // Nota: Aquí podrías enviar la imagen del local
            // await sock.sendMessage(from, { image: { url: config.localImage }, caption: '📍 Así es nuestro local' });
            return;
        }

        // Comandos del menú
        if (['hola', 'menu', 'menú', 'inicio', 'hi', 'hello', 'buenas'].some(cmd => lowerText.includes(cmd))) {
            response = getMenu(name);
        }
        else if (lowerText === '1' || lowerText.includes('servicio') || lowerText.includes('precio') || lowerText.includes('corte')) {
            response = getServices();
        }
        else if (lowerText === '2' || lowerText.includes('horario') || lowerText.includes('hora')) {
            response = getSchedule();
        }
        else if (lowerText === '3' || lowerText.includes('cita') || lowerText.includes('agendar') || lowerText.includes('reservar')) {
            response = getAppointment(name);
        }
        else if (lowerText === '0') {
            response = getMenu(name);
        }
        else if (lowerText.includes('gracias')) {
            response = `¡De nada, ${name}! 😊💈 ¡Te esperamos en Santo Barbero!`;
        }
        else if (lowerText.includes('adios') || lowerText.includes('bye') || lowerText.includes('chao')) {
            response = `¡Hasta pronto, ${name}! 👋💈 ¡Fue un placer!`;
        }
        else if (lowerText === 'no recordar' || lowerText === 'no recordatorios') {
            const clients = loadClients();
            if (clients[from]) {
                clients[from].reminderEnabled = false;
                saveClients(clients);
                response = `✅ Listo ${name}, no te enviaremos más recordatorios. Si cambias de opinión, escribe "recordar".`;
            }
        }
        else if (lowerText === 'recordar' || lowerText === 'recordatorios') {
            const clients = loadClients();
            if (clients[from]) {
                clients[from].reminderEnabled = true;
                saveClients(clients);
                response = `✅ Perfecto ${name}, te enviaremos recordatorios cada ${config.reminderDays} días 💈`;
            }
        }
        else {
            const aiResponse = await getAIResponse(text, name);
            response = aiResponse || `Hola ${name} 👋\n\nEscribe *menu* para ver las opciones 💈`;
        }

        await sock.sendMessage(from, { text: response });
        console.log(`📤 Respuesta enviada a ${name}`);
    });
}

// ═══════════════════════════════════════════════════════════════
// 🚀 INICIAR
// ═══════════════════════════════════════════════════════════════

console.log('╔════════════════════════════════════════╗');
console.log('║  💈 SANTO BARBERO - WHATSAPP BOT       ║');
console.log('║  Con recordatorios y base de datos    ║');
console.log('╚════════════════════════════════════════╝');

startBot();

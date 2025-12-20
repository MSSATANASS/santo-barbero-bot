/**
 * 🤖 WhatsApp Business Bot - SANTO BARBERO 💈
 * Usando @whiskeysockets/baileys (más estable y ligero)
 */

const { default: makeWASocket, DisconnectReason, useMultiFileAuthState } = require('@whiskeysockets/baileys');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const QRCode = require('qrcode');
const express = require('express');
const pino = require('pino');
const fs = require('fs');

// ═══════════════════════════════════════════════════════════════
// ⚙️ CONFIGURACIÓN
// ═══════════════════════════════════════════════════════════════

const config = {
    businessName: "Santo Barbero 💈",
    phone: "+52 999 223 5292",
    geminiApiKey: "AIzaSyCCnVi0ZW4oe_9_RVDUtXwe39Tcsrm1Txk",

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
📅 Domingos: Cerrado`
};

// ═══════════════════════════════════════════════════════════════
// 🌐 SERVIDOR WEB PARA QR
// ═══════════════════════════════════════════════════════════════

const app = express();
const PORT = 3000;
let currentQR = null;
let isConnected = false;

app.get('/', (req, res) => {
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
            .instructions { margin-top: 30px; text-align: left; background: rgba(255,255,255,0.05); padding: 20px; border-radius: 10px; }
            .instructions h3 { margin-bottom: 15px; color: #e94560; }
            .instructions ol { padding-left: 20px; }
            .instructions li { margin: 10px 0; color: #ddd; }
            .refresh-btn { margin-top: 20px; padding: 10px 30px; background: #e94560; border: none; border-radius: 25px; color: white; font-size: 1rem; cursor: pointer; }
            .refresh-btn:hover { background: #ff6b6b; }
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
            
            ${!isConnected ? `
            <div class="instructions">
                <h3>📋 Instrucciones:</h3>
                <ol>
                    <li>Abre <strong>WhatsApp</strong> en tu teléfono</li>
                    <li>Ve a <strong>Configuración → Dispositivos vinculados</strong></li>
                    <li>Toca <strong>"Vincular un dispositivo"</strong></li>
                    <li>Escanea el código QR de arriba</li>
                </ol>
            </div>
            ` : ''}
            
            <button class="refresh-btn" onclick="location.reload()">🔄 Actualizar</button>
        </div>
        <script>${!isConnected ? 'setTimeout(() => location.reload(), 3000);' : ''}</script>
    </body>
    </html>
    `);
});

app.listen(PORT, () => {
    console.log(`\n🌐 Abre http://localhost:${PORT} para ver el QR\n`);
});

// ═══════════════════════════════════════════════════════════════
// 🧠 GOOGLE GEMINI AI
// ═══════════════════════════════════════════════════════════════

const genAI = new GoogleGenerativeAI(config.geminiApiKey);
const model = genAI.getGenerativeModel({ model: "gemini-1.5-flash" });

const businessContext = `
Eres el asistente virtual de "${config.businessName}", una barbería con estilo.

SERVICIOS Y PRECIOS:
${config.catalog.map(s => `- ${s.name}: ${s.description} - ${s.price}`).join('\n')}

HORARIOS:
${config.schedule}

TELÉFONO: ${config.phone}

REGLAS:
1. Responde en español, amable y profesional
2. Respuestas cortas (2-3 oraciones máximo)
3. Usa emojis moderadamente 💈
4. Si no sabes algo, sugiere llamar o visitar
5. Promociona agendar citas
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

function getMenu(name) {
    return `¡Hola ${name}! 👋

Bienvenido a *${config.businessName}* ✂️

*1️⃣* Ver servicios y precios
*2️⃣* Horarios de atención  
*3️⃣* Agendar cita
*0️⃣* Repetir menú

Escribe el número o pregúntame lo que necesites 💈`;
}

function getServices() {
    let text = `✂️ *SERVICIOS Y PRECIOS*\n\n`;
    config.catalog.forEach((s, i) => {
        text += `*${i + 1}. ${s.name}*\n   ${s.description}\n   💰 ${s.price}\n\n`;
    });
    text += `━━━━━━━━━━━━━━━━━\nEscribe *3* para agendar cita`;
    return text;
}

function getSchedule() {
    return `🕐 *HORARIOS*\n\n${config.schedule}\n\n📍 Te esperamos en Santo Barbero!\n\nEscribe *3* para agendar cita`;
}

function getAppointment(name) {
    return `📅 *AGENDAR CITA*\n\nHola ${name}, para tu cita envíanos:\n\n📝 Tu nombre\n📆 Día y hora preferida\n✂️ Servicio que deseas\n\n📞 O llama/escribe al: ${config.phone}\n\n¡Te esperamos! 💈`;
}

// ═══════════════════════════════════════════════════════════════
// 🤖 BOT PRINCIPAL
// ═══════════════════════════════════════════════════════════════

async function startBot() {
    const { state, saveCreds } = await useMultiFileAuthState('./session');

    const sock = makeWASocket({
        auth: state,
        printQRInTerminal: true,
        logger: pino({ level: 'silent' })
    });

    // Guardar credenciales
    sock.ev.on('creds.update', saveCreds);

    // Manejar conexión
    sock.ev.on('connection.update', async (update) => {
        const { connection, lastDisconnect, qr } = update;

        if (qr) {
            console.log('\n📱 Escanea el QR con WhatsApp o visita http://localhost:3000\n');
            currentQR = await QRCode.toDataURL(qr);
            isConnected = false;
        }

        if (connection === 'close') {
            const shouldReconnect = lastDisconnect?.error?.output?.statusCode !== DisconnectReason.loggedOut;
            console.log('❌ Conexión cerrada. Reconectando:', shouldReconnect);
            if (shouldReconnect) {
                startBot();
            }
        } else if (connection === 'open') {
            isConnected = true;
            currentQR = null;
            console.log('\n╔════════════════════════════════════════╗');
            console.log('║  ✅ SANTO BARBERO BOT CONECTADO 💈     ║');
            console.log('╚════════════════════════════════════════╝\n');
        }
    });

    // Manejar mensajes
    sock.ev.on('messages.upsert', async ({ messages }) => {
        const msg = messages[0];

        if (!msg.message || msg.key.fromMe) return;

        const from = msg.key.remoteJid;
        const text = msg.message.conversation || msg.message.extendedTextMessage?.text || '';
        const name = msg.pushName || 'Cliente';

        console.log(`📨 [${new Date().toLocaleTimeString()}] ${name}: ${text}`);

        const lowerText = text.toLowerCase().trim();
        let response = '';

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
            response = `¡Hasta pronto, ${name}! 👋💈 ¡Fue un placer atenderte!`;
        }
        else {
            // Usar IA para respuestas no reconocidas
            const aiResponse = await getAIResponse(text, name);
            response = aiResponse || `Hola ${name} 👋\n\nEscribe *menu* para ver las opciones disponibles 💈`;
        }

        // Enviar respuesta
        await sock.sendMessage(from, { text: response });
        console.log(`📤 Respuesta enviada a ${name}`);
    });
}

// ═══════════════════════════════════════════════════════════════
// 🚀 INICIAR
// ═══════════════════════════════════════════════════════════════

console.log('╔════════════════════════════════════════╗');
console.log('║  💈 SANTO BARBERO - WHATSAPP BOT       ║');
console.log('║  Iniciando...                          ║');
console.log('╚════════════════════════════════════════╝');

startBot();

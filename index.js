// Import modules
import makeWASocket, { 
  useMultiFileAuthState, 
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore
} from '@whiskeysockets/baileys'
import pino from 'pino'
import qrcode from 'qrcode-terminal'

async function startSock() {
  const { state, saveCreds } = await useMultiFileAuthState('auth_info_baileys')
  const { version } = await fetchLatestBaileysVersion()

  const sock = makeWASocket({
    version,
    auth: {
      creds: state.creds,
      keys: makeCacheableSignalKeyStore(state.keys, pino({ level: 'silent' }))
    },
    printQRInTerminal: true,
    browser: ["Ubuntu", "Chrome", "22.04.4"],
    logger: pino({ level: 'silent' }),
    connectTimeoutMs: 60000,
    defaultQueryTimeoutMs: undefined,
    keepAliveIntervalMs: 10000,
    markOnlineOnConnect: true,
    syncFullHistory: false,
    getMessage: async (key) => {
      return { conversation: 'Message not available' }
    }
  })

  // Connection update handler
  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect, qr } = update

    if (qr) {
      console.log('\n=== QR CODE GENERATED ===')
      console.log('👉 Open WhatsApp on your phone')
      console.log('👉 Go to Settings > Linked Devices')
      console.log('👉 Tap "Link a Device"')
      console.log('👉 Scan the QR code below:\n')
      qrcode.generate(qr, { small: true })
      console.log('\n')
    }

    if (connection === 'close') {
      const statusCode = lastDisconnect?.error?.output?.statusCode
      const shouldReconnect = statusCode !== DisconnectReason.loggedOut
      
      console.log('Connection closed. Reason:', statusCode)
      
      if (statusCode === DisconnectReason.loggedOut) {
        console.log('🚪 Device Logged Out, Please Delete auth_info_baileys and Scan Again.')
      } else if (shouldReconnect) {
        console.log('🔄 Reconnecting...')
        setTimeout(() => startSock(), 3000)
      }
    } else if (connection === 'open') {
      console.log('✅ Connected successfully to WhatsApp!')
      console.log('🤖 Tag Everyone Bot is now running...')
      console.log('\n📋 Available Commands:')
      console.log('  !tagall <message> - Tag everyone in the group')
      console.log('  !help - Show help message\n')
    }
  })

  sock.ev.on('creds.update', saveCreds)

  // Message handler
  sock.ev.on('messages.upsert', async (m) => {
    try {
      const msg = m.messages[0]
      if (!msg.message || msg.key.fromMe) return

      const from = msg.key.remoteJid
      const isGroup = from.endsWith('@g.us')
      
      // Get message text
      const text = msg.message.conversation || 
                   msg.message.extendedTextMessage?.text ||
                   msg.message.imageMessage?.caption || ''

      const sender = msg.key.participant || msg.key.remoteJid
      
      console.log(`📩 Message from ${sender} in ${from}: ${text}`)

      // Only respond in group chats
      if (!isGroup) {
        await sock.sendMessage(from, { 
          text: '⚠️ This bot only works in group chats!\nAdd me to a group to use the tag everyone feature.' 
        })
        return
      }

      // Command: !tagall
      if (text.toLowerCase().startsWith('!tagall')) {
        try {
          // Get group metadata
          const groupMetadata = await sock.groupMetadata(from)
          const participants = groupMetadata.participants
          
          // Check if sender is admin
          const senderInfo = participants.find(p => p.id === sender)
          const isAdmin = senderInfo?.admin === 'admin' || senderInfo?.admin === 'superadmin'
          
          if (!isAdmin) {
            await sock.sendMessage(from, { 
              text: '❌ Only group admins can use this command!' 
            })
            return
          }

          // Extract custom message after !tagall
          const customMessage = text.slice(7).trim() || 'Attention Everyone! 📢'
          
          // Create mentions array
          const mentions = participants.map(p => p.id)
          
          // Build tagged message
          let tagMessage = `${customMessage}\n\n`
          tagMessage += `━━━━━━━━━━━━━━━\n`
          participants.forEach((p, i) => {
            tagMessage += `${i + 1}. @${p.id.split('@')[0]}\n`
          })
          tagMessage += `━━━━━━━━━━━━━━━\n`
          tagMessage += `Total: ${participants.length} members`
          
          // Send message with mentions
          await sock.sendMessage(from, {
            text: tagMessage,
            mentions: mentions
          })
          
          console.log(`✅ Tagged ${participants.length} members in ${groupMetadata.subject}`)
          
        } catch (error) {
          console.error('Error in tagall command:', error)
          await sock.sendMessage(from, { 
            text: '❌ Failed to tag everyone. Make sure the bot is admin or has proper permissions.' 
          })
        }
      }

      // Command: !help
      else if (text.toLowerCase() === '!help') {
        const helpText = `
🤖 *WhatsApp Tag Everyone Bot*
━━━━━━━━━━━━━━━

📋 *Available Commands:*

*!tagall* <message>
  └ Tag all group members
  └ Admin only command
  └ Example: !tagall Meeting at 5 PM

*!help*
  └ Show this help message

━━━━━━━━━━━━━━━
⚠️ Note: Only group admins can use !tagall
        `
        await sock.sendMessage(from, { text: helpText })
      }

      // Simple greetings
      else if (text.toLowerCase() === 'hi' || text.toLowerCase() === 'hello') {
        await sock.sendMessage(from, { 
          text: '👋 Hello! I\'m the Tag Everyone Bot.\nType *!help* to see available commands.' 
        })
      }

    } catch (error) {
      console.error('Error handling message:', error)
    }
  })

  return sock
}

// Start the bot
console.log('🚀 Starting WhatsApp Tag Everyone Bot...')
startSock().catch(err => {
  console.error('Failed to start bot:', err)
  process.exit(1)
})
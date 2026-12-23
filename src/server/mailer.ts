import { transaction, demo } from './store.ts'

let running = false

export async function processOutbox() {
  if (demo || running) return

  running = true

  try {
    const jobs = await transaction(db =>
      db.outbox
        .filter((job: any) =>
          job.expires > Date.now() &&
          job.next <= Date.now() &&
          job.attempts < 5
        )
        .slice(0, 10),
      true
    )

    for (const job of jobs) {
      try {
        const response = await fetch(
          'https://api.brevo.com/v3/smtp/email',
          {
            method: 'POST',

            headers: {
              'api-key': process.env.BREVO_API_KEY!,
              'Content-Type': 'application/json'
            },

            body: JSON.stringify({
              sender: {
                name: 'GymSync',
                email: process.env.SMTP_FROM
              },

              to: [{ email: job.to }],

              subject: 'GymSync Verification Code',

              htmlContent: `
                <h2>GymSync Verification</h2>
                <p>Your verification code is:</p>
                <h1>${job.code}</h1>
                <p>This code expires in 10 minutes.</p>
                <p>Do not share this code with anyone.</p>
              `
            }),

            signal: AbortSignal.timeout(10000)
          }
        )

        if (!response.ok) {
          throw new Error(`Brevo HTTP ${response.status}`)
        }

        await transaction(db => {
          db.outbox = db.outbox.filter(
            (x: any) => x.id !== job.id
          )
        })

        console.log('[Email] OTP submitted successfully')

      } catch (error) {
        console.error(
          '[Email] Delivery failed:',
          error instanceof Error
            ? error.message
            : 'Unknown error'
        )

        await transaction(db => {
          const entry = db.outbox.find(
            (x: any) => x.id === job.id
          )

          if (entry) {
            entry.attempts++
            entry.next =
              Date.now() + 15000 * entry.attempts
          }
        })
      }
    }
  } catch {
    console.error('[Email] Outbox processing failed')
  } finally {
    running = false
  }
}

export function startEmailWorker() {
  if (demo) return

  if (!process.env.BREVO_API_KEY ||
      !process.env.SMTP_FROM) {
    throw new Error('Email configuration missing')
  }

  console.log('[Email] Brevo worker started')

  void processOutbox()

  setInterval(() => {
    void processOutbox()
  }, 5000)
}
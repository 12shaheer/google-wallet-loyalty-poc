import { createHash, randomUUID, timingSafeEqual } from 'node:crypto'
import * as wallet from '../lib/wallet.js'

const { Problem, preview } = wallet
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const digest = value => createHash('sha256').update(value).digest()

function authorize(request) {
  const key = process.env.ADMIN_KEY
  if (!key) throw new Problem(503, 'Set ADMIN_KEY on the server to enable the dashboard.')
  if (!timingSafeEqual(digest('Bearer ' + key), digest(request.headers.get('authorization') || ''))) {
    throw new Problem(401, 'The admin key is incorrect.')
  }
}

function cardId(value) {
  if (typeof value !== 'string' || !uuid.test(value)) throw new Problem(400, 'Invalid card ID.')
  return value
}

function balance(value) {
  if (!Number.isInteger(value) || value < 0 || value > 2147483647) {
    throw new Problem(400, 'Enter a whole points balance between 0 and 2,147,483,647.')
  }
  return value
}

function string(value, max, label, required = true) {
  if (typeof value !== 'string' || value.trim().length > max || (required && !value.trim())) {
    throw new Problem(400, label + ' must be ' + (required ? '1–' : '0–') + max + ' characters.')
  }
  return value.trim()
}

function coordinates(value) {
  if (!Array.isArray(value) || value.length > 10) throw new Problem(400, 'Enter up to ten coordinate pairs.')
  return value.map(point => {
    const { latitude, longitude } = point || {}
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude) ||
      Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
      throw new Problem(400, 'Latitude must be −90 to 90 and longitude −180 to 180.')
    }
    return { latitude, longitude }
  })
}

function offer(program) {
  return program?.textModulesData?.find(item => item.id === 'current_offer')?.body || ''
}

function summary(object) {
  return {
    id: object.id.split('.member_').at(-1),
    points: object.loyaltyPoints?.balance?.int ?? 0,
    saved: object.hasUsers === true
  }
}

async function dashboard(pageToken) {
  const program = await wallet.getClass()
  if (!program) return { preview, program: null, cards: [] }
  const page = await wallet.listCards(pageToken)
  return {
    preview,
    program: {
      name: program.programName, review: program.reviewStatus, offer: offer(program),
      locations: program.merchantLocations || [], messages: program.messages || []
    },
    cards: (page.resources || []).map(summary).filter(card => uuid.test(card.id)),
    next: page.pagination?.nextPageToken || null
  }
}

async function action(data, request) {
  if (data.action === 'claim') {
    const object = await wallet.getCard(cardId(data.id))
    const program = await wallet.getClass()
    return {
      preview, program: program.programName, offer: offer(program),
      points: summary(object).points, saveUrl: preview ? null : wallet.saveUrl(object)
    }
  }
  authorize(request)
  switch (data.action) {
    case 'dashboard':
      return dashboard(string(data.pageToken ?? '', 4096, 'Page token', false))
    case 'initialize':
      await wallet.createClass()
      return { ok: true }
    case 'issue':
      return summary(await wallet.createCard(randomUUID(), balance(data.points)))
    case 'points': {
      const id = cardId(data.id)
      const existing = await wallet.getCard(id)
      const value = balance(data.points)
      if (summary(existing).points === value) return { changed: false }
      await wallet.patchCard(id, {
        loyaltyPoints: wallet.points(value),
        ...(data.notify === true ? { notifyPreference: 'NOTIFY_ON_UPDATE' } : {})
      })
      return { changed: true }
    }
    case 'offer': {
      const body = string(data.offer, 500, 'Offer', false)
      const program = await wallet.getClass()
      if (!program) throw new Problem(404, 'Initialize the loyalty program first.')
      const modules = (program.textModulesData || []).filter(item => item.id !== 'current_offer')
      if (body) modules.push({ id: 'current_offer', header: 'Current offer', body })
      await wallet.patchClass({ textModulesData: modules })
      return { ok: true }
    }
    case 'locations':
      await wallet.patchClass({ merchantLocations: coordinates(data.locations) })
      return { ok: true }
    case 'message':
      await wallet.addMessage({
        id: randomUUID(), header: string(data.title, 50, 'Title'), body: string(data.message, 250, 'Message'),
        messageType: data.notify === true ? 'TEXT_AND_NOTIFY' : 'TEXT'
      })
      return { ok: true }
    case 'remove-message': {
      const id = cardId(data.id)
      const program = await wallet.getClass()
      if (!program) throw new Problem(404, 'Initialize the loyalty program first.')
      await wallet.patchClass({ messages: (program.messages || []).filter(message => message.id !== id) })
      return { ok: true }
    }
    default:
      throw new Problem(400, 'Unknown action.')
  }
}

function json(value, status = 200) {
  return Response.json(value, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } })
}

export default {
  async fetch(request) {
    if (request.method !== 'POST') return json({ error: 'Use POST.' }, 405)
    if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') {
      return json({ error: 'Use application/json.' }, 415)
    }
    try {
      const raw = await request.text()
      if (raw.length > 8192) return json({ error: 'Request too large.' }, 413)
      let data
      try { data = JSON.parse(raw) } catch { throw new Problem(400, 'Invalid JSON.') }
      if (!data || typeof data !== 'object') throw new Problem(400, 'Expected an action.')
      return json(await action(data, request))
    } catch (error) {
      if (error instanceof Problem) return json({ error: error.message }, error.status)
      console.error('Unexpected Wallet handler failure', error.name)
      return json({ error: 'Unexpected server error.' }, 500)
    }
  }
}

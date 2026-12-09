import { createPrivateKey, sign } from 'node:crypto'

export class Problem extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

const env = process.env
export const preview = (env.WALLET_MODE || 'preview') === 'preview'
export const program = env.PROGRAM_NAME || 'Fieldwork Rewards'
const issuer = preview ? 'preview' : env.GOOGLE_WALLET_ISSUER_ID
export const classId = issuer + '.' + (env.GOOGLE_WALLET_CLASS_SUFFIX || 'loyalty_poc')
const oauthUrl = 'https://oauth2.googleapis.com/token'
let credentials
let accessToken
let refreshing

function setup() {
  if (!preview && (env.WALLET_MODE !== 'google' || !/^\d+$/.test(issuer || '') ||
    !/^[a-zA-Z0-9_.-]+$/.test(classId) || !/^https:\/\/[^/]+$/.test(env.PUBLIC_ORIGIN || '') ||
    (env.PROGRAM_LOGO_URL && !env.PROGRAM_LOGO_URL.startsWith('https://')) ||
    (env.ADMIN_KEY || '').length < 24 || env.ADMIN_KEY === 'local-preview')) {
    throw new Problem(503, 'Configure the Google issuer ID, HTTPS origin, credentials, and a private admin key (24+ characters).')
  }
  if (!credentials) {
    try {
      const { client_email, private_key } = JSON.parse(env.GOOGLE_SERVICE_ACCOUNT_JSON)
      if (!client_email) throw new Error()
      credentials = { email: client_email, key: createPrivateKey(private_key) }
    } catch {
      throw new Problem(503, 'Set GOOGLE_SERVICE_ACCOUNT_JSON to the complete service account key JSON.')
    }
  }
  return credentials
}

function jwt(claims, key) {
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url')
  const data = encode({ alg: 'RS256', typ: 'JWT' }) + '.' + encode(claims)
  return data + '.' + sign('RSA-SHA256', data, key).toString('base64url')
}

async function googleFetch(url, options) {
  try {
    return await fetch(url, { ...options, signal: AbortSignal.timeout(12_000) })
  } catch {
    throw new Problem(502, 'Google could not be reached. For a notification, check Wallet before retrying.')
  }
}

async function token() {
  const { email, key } = setup()
  if (accessToken?.expires > Date.now()) return accessToken.value
  refreshing ??= (async () => {
    const iat = Math.floor(Date.now() / 1000)
    const assertion = jwt({
      iss: email, scope: 'https://www.googleapis.com/auth/wallet_object.issuer',
      aud: oauthUrl, iat, exp: iat + 3600
    }, key)
    const response = await googleFetch(oauthUrl, {
      method: 'POST',
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion })
    })
    const data = await response.json().catch(() => ({}))
    if (!response.ok || !data.access_token) throw new Problem(502, 'Google authentication failed. Check the service account key.')
    accessToken = { value: data.access_token, expires: Date.now() + (data.expires_in - 60) * 1000 }
    return accessToken.value
  })().finally(() => { refreshing = undefined })
  return refreshing
}

async function call(path, method = 'GET', body) {
  const response = await googleFetch('https://walletobjects.googleapis.com/walletobjects/v1/' + path, {
    method, headers: { Authorization: 'Bearer ' + await token(), 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    if (response.status === 401) accessToken = undefined
    const message = data.error?.message || 'Request failed.'
    const status = response.status >= 500 ? 502 : response.status
    throw new Problem(status, 'Google Wallet: ' + message)
  }
  return data
}

export const points = value => ({ label: 'Points', balance: { int: value } })
const seed = {
  id: classId, programName: program, issuerName: env.ISSUER_NAME || 'Fieldwork',
  programLogo: { sourceUri: { uri: env.PROGRAM_LOGO_URL || env.PUBLIC_ORIGIN + '/logo.png' } },
  hexBackgroundColor: '#173d31', reviewStatus: 'UNDER_REVIEW',
  multipleDevicesAndHoldersAllowedStatus: 'ONE_USER_ALL_DEVICES'
}
let localClass = { ...seed, reviewStatus: 'APPROVED' }
const localCards = new Map()

export const objectId = id => issuer + '.member_' + id

export async function getClass() {
  if (preview) return localClass
  try {
    return await call('loyaltyClass/' + classId)
  } catch (error) {
    if (error.status === 404) return null
    throw error
  }
}

export async function createClass() {
  if (preview) return localClass
  try {
    return await call('loyaltyClass', 'POST', seed)
  } catch (error) {
    if (error.status === 409) return getClass()
    throw error
  }
}

export async function patchClass(changes) {
  if (preview) return (localClass = { ...localClass, ...changes })
  return call('loyaltyClass/' + classId, 'PATCH', { ...changes, reviewStatus: 'UNDER_REVIEW' })
}

export async function listCards(pageToken) {
  if (preview) return { resources: Array.from(localCards.values()) }
  const query = new URLSearchParams({ classId, maxResults: '30' })
  if (pageToken) query.set('token', pageToken)
  return call('loyaltyObject?' + query)
}

export async function getCard(id) {
  const object = preview ? localCards.get(id) : await call('loyaltyObject/' + objectId(id))
  if (!object || object.classId !== classId) throw new Problem(404, 'Card not found.')
  return object
}

export async function createCard(id, balance) {
  const object = {
    id: objectId(id), classId, state: 'ACTIVE', accountId: id,
    loyaltyPoints: points(balance)
  }
  if (preview) {
    localCards.set(id, { ...object, hasUsers: false })
    return localCards.get(id)
  }
  return call('loyaltyObject', 'POST', object)
}

export async function patchCard(id, changes) {
  if (preview) {
    const { notifyPreference, ...stored } = changes
    const object = { ...await getCard(id), ...stored }
    localCards.set(id, object)
    return object
  }
  return call('loyaltyObject/' + objectId(id), 'PATCH', changes)
}

export async function addMessage(message) {
  if (!preview) return call('loyaltyClass/' + classId + '/addMessage', 'POST', { message })
  const messages = localClass.messages || []
  if (messages.length >= 10) throw new Problem(409, 'Remove a previous message before adding another.')
  localClass = { ...localClass, messages: [...messages, message] }
}

export function saveUrl(object) {
  const { email, key } = setup()
  const claims = {
    iss: email, aud: 'google', typ: 'savetowallet', iat: Math.floor(Date.now() / 1000),
    origins: [new URL(env.PUBLIC_ORIGIN).host], payload: { loyaltyObjects: [{ id: object.id }] }
  }
  return 'https://pay.google.com/gp/v/save/' + jwt(claims, key)
}

const $ = selector => document.querySelector(selector)
const number = new Intl.NumberFormat('en')
let adminKey = ''
let page = ''
let nextPage = ''
let data
let busy = false

async function api(action, fields = {}) {
  const response = await fetch('/api/wallet', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(action !== 'claim' && adminKey ? { Authorization: 'Bearer ' + adminKey } : {})
    },
    body: JSON.stringify({ action, ...fields })
  })
  const result = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(result.error || 'The server could not complete the request.')
  return result
}

function element(tag, text, className) {
  const node = document.createElement(tag)
  if (text) node.textContent = text
  if (className) node.className = className
  return node
}

function status(selector, message, error = false) {
  const node = $(selector)
  node.textContent = message
  node.classList.toggle('error', error)
}

function invite(id) {
  const url = new URL('/', location.origin)
  url.hash = 'card=' + id
  return url.href
}

function showLink(id) {
  $('#issued-url').value = invite(id)
  $('#issued').hidden = false
}

async function route() {
  const hash = location.hash
  const admin = hash === '#admin'
  const support = hash === '#support'
  $('#admin').hidden = !admin
  $('#support').hidden = !support
  $('#home').hidden = admin || support
  document.title = support ? 'Customer support | Fieldwork Rewards' : 'Fieldwork Rewards'
  if (support) {
    $('#support-title').focus()
    return
  }
  if (admin) return

  $('#wallet-link').hidden = true
  $('#wallet-link').removeAttribute('href')
  $('#preview-note').hidden = true
  $('#pass-program').textContent = 'Fieldwork Rewards'
  $('#pass-points').textContent = '—'
  $('#pass-offer').hidden = true
  $('#welcome-copy').textContent = 'Use the personal link from your test administrator to add your loyalty card to Google Wallet.'
  status('#claim-error', '')
  if (!hash.startsWith('#card=')) return

  status('#claim-error', 'Loading your card…')
  try {
    const card = await api('claim', { id: hash.slice(6) })
    if (location.hash !== hash) return
    $('#pass-program').textContent = card.program
    $('#pass-points').textContent = number.format(card.points)
    $('#pass-offer').textContent = card.offer
    $('#pass-offer').hidden = !card.offer
    $('#welcome-copy').textContent = 'Add your personal loyalty card using an approved tester Google account.'
    $('#preview-note').hidden = !card.preview
    if (card.saveUrl) {
      $('#wallet-link').href = card.saveUrl
      $('#wallet-link').hidden = false
    }
    status('#claim-error', '')
  } catch (error) {
    if (location.hash === hash) status('#claim-error', error.message, true)
  }
}

function renderCard(card) {
  const item = element('article')
  item.append(element('strong', 'Member ' + card.id.slice(0, 8)))
  item.append(element('p', card.saved ? 'Saved in Google Wallet' : 'Save not reported by Google Wallet'))
  const form = element('form')
  const balance = element('input')
  Object.assign(balance, { type: 'number', min: '0', max: '2147483647', step: '1', required: true, value: card.points })
  const label = element('label', 'Points balance')
  label.append(balance)
  const notify = element('input')
  notify.type = 'checkbox'
  const check = element('label', '', 'check')
  check.append(notify, ' Request a points update push')
  const row = element('div', '', 'row')
  const button = element('button', 'Update points')
  const link = element('button', 'Show card link', 'secondary')
  link.type = 'button'
  link.addEventListener('click', () => {
    showLink(card.id)
    $('#issued-url').focus()
  })
  row.append(button, link)
  form.append(label, check, row)
  form.addEventListener('submit', event => {
    event.preventDefault()
    run(button, async () => {
      const result = await api('points', { id: card.id, points: balance.valueAsNumber, notify: notify.checked })
      return result.changed ? 'Points updated.' : 'Points were already at that balance.'
    })
  })
  item.append(form)
  return item
}

function renderMessage(message) {
  const item = element('article')
  item.append(element('strong', message.header), element('p', message.body))
  if (message.id && /^[0-9a-f-]{36}$/.test(message.id)) {
    const button = element('button', 'Remove message', 'secondary')
    button.addEventListener('click', () => run(button, async () => {
      await api('remove-message', { id: message.id })
      return 'Message removed from card details.'
    }))
    item.append(button)
  }
  return item
}

function showField(selector, value) {
  const field = $(selector)
  const edited = field.value !== field.defaultValue
  field.defaultValue = value
  if (!edited) field.value = value
}

async function load(pageToken = page) {
  data = await api('dashboard', { pageToken })
  page = pageToken
  nextPage = data.next
  $('#login').hidden = true
  $('#logout').hidden = false
  $('#initialize').hidden = Boolean(data.program)
  $('#workspace').hidden = !data.program
  if (!data.program) return

  const { program, cards, preview } = data
  $('#mode').textContent = preview ? 'Local preview · no Wallet delivery' : 'Google Wallet API · ' + (program.review || 'Review pending')
  showField('[name="offer"]', program.offer)
  showField('[name="locations"]', program.locations.map(point => point.latitude + ', ' + point.longitude).join('\n'))
  $('#cards').replaceChildren(...(cards.length ? cards.map(renderCard) : [element('p', 'No member cards on this page.')]))
  $('#messages').replaceChildren(...program.messages.map(renderMessage))
  $('#first').hidden = !page
  $('#next').hidden = !nextPage
}

async function run(button, operation, refresh = true) {
  if (busy) return
  busy = true
  button.disabled = true
  status('#notice', 'Working…')
  let message
  try {
    message = await operation()
    if (refresh) await load()
    status('#notice', message || '')
  } catch (error) {
    status('#notice', message ? message + ' Dashboard refresh failed. ' + error.message : error.message, true)
  } finally {
    busy = false
    button.disabled = false
  }
}

function submit(selector, operation, refresh = true) {
  $(selector).addEventListener('submit', event => {
    event.preventDefault()
    const form = event.currentTarget
    run(form.querySelector('button'), () => operation(form.elements), refresh)
  })
}

submit('#login', async fields => {
  adminKey = fields.key.value
  fields.key.value = ''
  try {
    await load('')
  } catch (error) {
    adminKey = ''
    throw error
  }
}, false)

$('#logout').addEventListener('click', () => {
  if (busy) return
  adminKey = ''
  data = undefined
  $('#workspace').hidden = true
  $('#initialize').hidden = true
  $('#logout').hidden = true
  $('#login').hidden = false
  $('#issued').hidden = true
  $('#issued-url').value = ''
  $('#cards').replaceChildren()
  $('#messages').replaceChildren()
  for (const name of ['offer', 'locations']) {
    const field = $('[name="' + name + '"]')
    field.value = field.defaultValue = ''
  }
  $('#message').reset()
  status('#notice', '')
  $('#key').focus()
})

$('#setup').addEventListener('click', event => run(event.currentTarget, async () => {
  await api('initialize')
  return 'Program created.'
}))
$('#refresh').addEventListener('click', event => run(event.currentTarget, async () => {
  await load()
  return 'Dashboard refreshed.'
}, false))
$('#first').addEventListener('click', event => run(event.currentTarget, () => load(''), false))
$('#next').addEventListener('click', event => run(event.currentTarget, () => load(nextPage), false))

submit('#issue', async fields => {
  const card = await api('issue', { points: fields.points.valueAsNumber })
  showLink(card.id)
  return 'Card created. Share the private link with your tester.'
})

submit('#offer', async fields => {
  await api('offer', { offer: fields.offer.value })
  fields.offer.value = fields.offer.defaultValue = fields.offer.value.trim()
  return 'Offer saved to the loyalty program.'
})

submit('#locations', async fields => {
  const locations = fields.locations.value.split(/\r?\n/).filter(line => line.trim()).map(line => {
    const pair = line.split(',').map(value => value.trim())
    if (pair.length !== 2 || pair.some(value => !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value))) {
      throw new Error('Enter one latitude, longitude pair per line.')
    }
    return { latitude: Number(pair[0]), longitude: Number(pair[1]) }
  })
  await api('locations', { locations })
  fields.locations.defaultValue = fields.locations.value
  return 'Store locations saved.'
})

submit('#message', async fields => {
  const notify = fields.notify.checked
  await api('message', { title: fields.title.value, message: fields.message.value, notify })
  fields.title.value = fields.message.value = ''
  if (data.preview) return 'Message saved in local preview.'
  return notify ? 'Message published and push requested. Verify delivery on a tester device.' : 'Message published to card details.'
})

$('#copy-issued').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText($('#issued-url').value)
    status('#notice', 'Private link copied.')
  } catch {
    $('#issued-url').select()
    status('#notice', 'Copy the selected link from the field.')
  }
})

$('#support-form').addEventListener('submit', event => {
  event.preventDefault()
  const form = event.currentTarget
  if (!form.elements.description.value.trim()) {
    status('#support-receipt', 'Describe the issue before submitting.', true)
    form.elements.description.focus()
    return
  }
  form.reset()
  status('#support-receipt', 'Test request submitted. No message was sent.')
})

window.addEventListener('hashchange', route)
route()

const picker = document.querySelector<HTMLElement>('.topic-picker')!
const trigger = picker.querySelector('button')!
const menu = picker.querySelector<HTMLElement>('[role=listbox]')!
const options = [...menu.querySelectorAll<HTMLElement>('[role=option]')]
const topics = [...document.querySelectorAll<HTMLAnchorElement>('.topics a')]
const panels = [...document.querySelectorAll<HTMLElement>('.answers section')]

export function showTopic(target: Element | null) {
  const panel = target?.closest<HTMLElement>('.answers section')
  if (!panel || panel.hasAttribute('data-current')) return false
  closeMenu()
  trigger.querySelector('span')!.textContent = panel.querySelector('h3')!.textContent
  for (const option of options) {
    option.setAttribute('aria-selected', String(option.dataset.topic === panel.id))
  }
  for (const section of panels) {
    section.toggleAttribute('data-current', section === panel)
    if (section !== panel) section.querySelector('details[open]')?.removeAttribute('open')
  }
  for (const link of topics) {
    if (link.hash === '#' + panel.id) link.setAttribute('aria-current', 'location')
    else link.removeAttribute('aria-current')
  }
  return true
}

// Switch the list in place. Keep the topic menu in view and preserve link history.
function selectTopic(id: string) {
  showTopic(document.getElementById(id))
  if (location.hash !== '#' + id) history.pushState(null, '', '#' + id)
}

// Keep focus on the trigger so Escape can discard a pending keyboard choice.
let active = 0

function highlight(index: number) {
  active = index
  for (const option of options) option.toggleAttribute('data-active', option === options[index])
  trigger.setAttribute('aria-activedescendant', options[index].id)
  options[index].scrollIntoView({ block: 'nearest' })
}

function openMenu() {
  trigger.focus({ preventScroll: true })
  menu.hidden = false
  trigger.setAttribute('aria-expanded', 'true')
  const rect = trigger.getBoundingClientRect()
  const below = innerHeight - rect.bottom
  menu.classList.toggle('above', below < menu.scrollHeight + 12 && rect.top > below)
  highlight(options.findIndex((option) => option.getAttribute('aria-selected') === 'true'))
}

function closeMenu() {
  menu.hidden = true
  trigger.setAttribute('aria-expanded', 'false')
  trigger.removeAttribute('aria-activedescendant')
}

function commit(option: HTMLElement) {
  closeMenu()
  selectTopic(option.dataset.topic!)
}

trigger.addEventListener('click', () => (menu.hidden ? openMenu() : closeMenu()))
trigger.addEventListener('blur', closeMenu)
document.addEventListener('pointerdown', (event) => {
  if (!menu.hidden && !picker.contains(event.target as Node)) closeMenu()
})
menu.addEventListener('pointerdown', (event) => event.preventDefault())
for (const option of options) option.addEventListener('click', () => commit(option))

trigger.addEventListener('keydown', (event) => {
  const { key } = event
  if (event.ctrlKey || event.metaKey || event.altKey) return
  if (key === 'Escape' && !menu.hidden) {
    event.preventDefault()
    closeMenu()
    return
  }
  if (key === 'Enter' || key === ' ') {
    event.preventDefault()
    if (menu.hidden) openMenu()
    else commit(options[active])
    return
  }
  const initial =
    key.length === 1
      ? options.findIndex((option) =>
          option.textContent.trim().toLowerCase().startsWith(key.toLowerCase()),
        )
      : -1
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(key) && initial < 0) return
  event.preventDefault()
  if (menu.hidden) openMenu()
  if (initial >= 0) highlight(initial)
  else if (key === 'Home') highlight(0)
  else if (key === 'End') highlight(options.length - 1)
  else highlight((active + (key === 'ArrowDown' ? 1 : -1) + options.length) % options.length)
})

for (const link of topics) {
  link.addEventListener('click', (event) => {
    if (event.button || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
    event.preventDefault()
    selectTopic(link.hash.slice(1))
  })
}

function syncTopic() {
  const target = document.getElementById(location.hash.slice(1))
  if (!target?.closest('.answers')) {
    showTopic(panels[0])
    return
  }
  const changed = showTopic(target)
  const answer = target.closest('details')
  if (answer) answer.open = true
  if ((changed || answer) && !document.body.classList.contains('smooth')) target.scrollIntoView()
}

syncTopic()
window.addEventListener('hashchange', syncTopic)

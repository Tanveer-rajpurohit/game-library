import type { Game } from '../game'
import { CLASSES } from '../sim/ship'
import { CHART_PRICE, MOST, SHIP_PRICE, type Upgrade } from '../sim/voyage'

const $ = (id: string) => document.getElementById(id)!
interface Ware {
  name: string
  line: string
  price: number
  buy: () => boolean
}
/** What this port sells, in the order most people need it. */
export function port(game: Game) {
  const v = game.voyage
  const p = v.progress
  $('port-title').textContent = v.shore?.island.name ?? 'Port'
  $('port-gold').textContent = `You have ${p.gold} gold.`
  const list: Ware[] = []
  const fix = v.repairPrice()
  if (fix > 0)
    list.push({
      name: 'Repairs',
      line: p.gold < fix ? 'As much as your gold covers' : 'Hull and sails like new',
      price: Math.min(fix, Math.max(1, p.gold)),
      buy: () => v.repair(),
    })
  if (v.chartForSale())
    list.push({
      name: 'Chart piece',
      line: 'The seller swears it is real',
      price: CHART_PRICE,
      buy: () => v.buyChart(),
    })
  const up: [Upgrade, string, string][] = [
    ['guns', 'Better guns', 'Harder hits, quicker loading, truer aim'],
    ['hull', 'Stronger hull', 'Takes nearly a third more'],
    ['sails', 'Finer sails', 'A little faster on every wind'],
  ]
  for (const [u, name, line] of up)
    if (v.level(u) < MOST)
      list.push({
        name: `${name} ${v.level(u) + 1} of ${MOST}`,
        line,
        price: v.upgradePrice(u),
        buy: () => v.upgrade(u),
      })
  for (const m of v.forHire())
    list.push({
      name: m.name,
      line: `${m.job}. ${m.perk}`,
      price: m.price,
      buy: () => v.hire(m.id),
    })
  for (const k of ['brig', 'galleon'] as const)
    if (SHIP_PRICE[k] > SHIP_PRICE[p.ship])
      list.push({
        name: `A ${CLASSES[k].name.toLowerCase()}`,
        line: `${CLASSES[k].guns} guns a side, tougher, slower to turn`,
        price: SHIP_PRICE[k],
        buy: () => v.buyShip(k),
      })
  const focus = document.activeElement?.closest('li')
  const at = focus ? [...$('wares').children].indexOf(focus) : -1
  $('wares').replaceChildren(
    ...list.map((w) => {
      const li = document.createElement('li')
      const t = document.createElement('div')
      t.append(
        Object.assign(document.createElement('b'), { textContent: w.name }),
        Object.assign(document.createElement('span'), { textContent: w.line }),
      )
      const b = Object.assign(document.createElement('button'), {
        type: 'button',
        textContent: w.price ? `${w.price} gold` : 'Free',
        disabled: p.gold < w.price,
      })
      b.setAttribute('aria-label', `Buy ${w.name} for ${w.price} gold`)
      b.onclick = () => {
        if (!w.buy()) return
        game.sound.coins()
        game.refit()
        port(game)
      }
      li.append(t, b)
      return li
    }),
  )
  if (at >= 0) {
    const all = [...$('wares').querySelectorAll<HTMLElement>('button:not(:disabled)')]
    ;(all[Math.min(at, all.length - 1)] ?? $('leave')).focus()
  }
}

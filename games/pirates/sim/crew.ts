/** The eight you can sail with, or as. Each one makes the ship better at something while aboard. */
export interface Mate {
  id: string
  name: string
  job: string
  /** What they do for you, in plain words */
  perk: string
  /** Gold to hire, or 0 if they join some other way */
  price: number
  /** Where to find them */
  at: 'start' | 'lantern' | 'salt' | 'gull' | 'vixen'
}
export const CREW: readonly Mate[] = [
  {
    id: 'crow',
    name: 'Silas Crow',
    job: 'Captain',
    perk: 'Everyone fights a little harder',
    price: 250,
    at: 'lantern',
  },
  {
    id: 'marrow',
    name: 'Red Marrow',
    job: 'Gunner',
    perk: 'Guns reload faster',
    price: 200,
    at: 'start',
  },
  {
    id: 'tom',
    name: 'Big Tom',
    job: 'Carpenter',
    perk: 'Patches the hull while you sail',
    price: 200,
    at: 'start',
  },
  {
    id: 'ash',
    name: 'Ash Vane',
    job: 'Navigator',
    perk: 'The ship turns quicker',
    price: 150,
    at: 'lantern',
  },
  {
    id: 'juno',
    name: 'Juno Reef',
    job: 'Sailmaker',
    perk: 'More speed from every sail',
    price: 260,
    at: 'salt',
  },
  {
    id: 'pike',
    name: 'Pike',
    job: 'Swordhand',
    perk: 'Hits harder on deck',
    price: 320,
    at: 'salt',
  },
  {
    id: 'wren',
    name: 'Doctor Wren',
    job: 'Surgeon',
    perk: 'Gets you back on your feet once a fight',
    price: 0,
    at: 'gull',
  },
  {
    id: 'sol',
    name: 'Sol',
    job: 'Lookout',
    perk: 'Shows ships and treasure from further off',
    price: 0,
    at: 'vixen',
  },
]
export type MateId = (typeof CREW)[number]['id']
export const mate = (id: string) => CREW.find((m) => m.id === id)!

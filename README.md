# The Seekers' Cabinet

Formerly **Legacy Buyers**. Remade on 29 Dec 2026 for discovery-led connecting: the seekers and gatherings side of [The Curiosity Atlas](https://mhccog.github.io/wealth-trade-map/).

**Live:** https://mhccog.github.io/seekers-cabinet/ (private, passphrase)
**Enquiry page:** https://mhccog.github.io/seekers-cabinet/enquire/ (public, `noindex`)

The old [Legacy Buyers repository](https://github.com/mhccog/legacy-buyers) remains only to redirect previous links here.

## What it does

- **Today:** one next action, open quests, gatherings ahead, latest finds logged on the atlas.
- **Quests:** client briefs, what someone is hunting for or wants to experience. Stages (New, On the hunt, Found something, Introduced, Settled), next step, follow-up date, budget in their words, fee noted, linked finds and commissions, history.
- **Gatherings:** dinner and salon planner with a guest list, each guest's "world", confirmed switch, and a guest mix count.
- **People:** seekers, clients, patrons, commissioners, organisations, hosts, makers and guests, with follow-ups.
- **More:** Pairings (unlikely collaborations between two makers), Commissions (with the fee noted), Commissioners (26 researched organisations that commission this kind of work, in `commissioners.json`), Enquiries, Finds (field notes from the atlas), Playbook (19 lines of work, `playbook.json`), editable stage names.
- Listen buttons use device voices with a voice choice.

## Look

Sibling of The Curiosity Atlas: same warm paper and brass, with an oxblood header. Fraunces and Karla, self-hosted in `fonts/`.

## Storage

Private data is in the Worker key `cabinet` (`GET`/`PUT /cabinet`, passphrase in `X-App-Key`), shared with the atlas field notes. The older `buyers` document is never written by this site; if it holds anything, More shows it read-only. Enquiries arrive through `POST /intake` with a `kind`, and accepting one creates a quest in `cabinet`.

`prospects.json` is the earlier list of business buyers. It is kept in the repo for the record but no longer shown.

Local testing: opened from localhost, the site talks to the local Worker on port 8797. `?preview=1` opens an empty cabinet and never reads or writes the Worker.

// Offline reference cards (Field tools → Reference, and the print binder). Based on CDC, EPA, USDA, FEMA,
// American Red Cross / AHA and Stop the Bleed public guidance, and for the later ones NHS, FDA, WHO, National Kidney Foundation, American Stroke
// Association, Epilepsy Foundation, National Weather Service and US Forest Service pages. They are reminders, not training.

export type RefCard = { key: string; icon: string; title: string; body: string };

export const REFERENCE: RefCard[] = [
  {
    key: 'water', icon: '💧', title: 'Water: storage and treatment',
    body: `- Store **4 L (1 gal) per person per day**; more in heat, for nursing mothers, the sick and pets.
- Hidden water: the water heater (turn off its power or gas first, drain from the bottom valve), toilet **tank** (not the bowl), ice, canned food liquid.
- **Boil**: a rolling boil for **1 minute** (3 minutes above 2,000 m / 6,500 ft). Let it cool covered.
- **Bleach** (plain, unscented, 6–8.25 %): 8 drops per gallon of 6 % (6 drops of 8.25 %), about 2 drops per liter. Double for cloudy or very cold water. Stir, wait **30 minutes**; it should smell faintly of chlorine. Field tools → Water works out any amount.
- Filter cloudy water through cloth first. Filters remove bacteria and protozoa; most do **not** remove viruses or chemicals unless the label says so.
- Never drink floodwater or water that may hold fuel or chemicals: treatment does not make it safe.
- Do not ration drinking water: drink what you need today and find more tomorrow. Cut washing water first.`,
  },
  {
    key: 'food', icon: '🧊', title: 'Food safety in a power outage',
    body: `- Keep the doors closed. A closed fridge stays cold about **4 hours**; a full freezer about **48 hours** (24 if half full).
- Fridge food (meat, fish, dairy, eggs, leftovers, cut fruit) above **4 °C / 40 °F for more than 2 hours**: throw it out.
- Freezer food that still has ice crystals or is at 4 °C / 40 °F or below can be refrozen or cooked.
- Never taste food to check it. **When in doubt, throw it out.**
- Eat in this order: fridge → freezer → pantry. Keep a thermometer in the fridge and freezer.
- Cook with grills and camp stoves **outdoors only**.`,
  },
  {
    key: 'co', icon: '☠️', title: 'Generators and carbon monoxide',
    body: `- Never run a generator, grill, camp stove or charcoal **inside** a home, garage, basement or shed, even with doors and windows open.
- Keep a generator at least **6 m (20 ft)** from windows, doors and vents, pointing the exhaust away.
- Use battery or battery-backup CO alarms on every floor and near sleeping areas.
- CO symptoms: headache, dizziness, weakness, nausea, vomiting, chest pain, confusion. People asleep or drunk can die before they notice.
- If you suspect CO: **get everyone to fresh air at once** and call emergency services.
- Refuel only when the generator is off and cool. Store fuel outside living areas in approved cans.
- Never plug a generator into a wall outlet ("back-feeding"): it can kill utility workers. Use a transfer switch installed by an electrician.`,
  },
  {
    key: 'bleeding', icon: '🩸', title: 'Stop the bleed',
    body: `1. Make sure the scene is safe. Call emergency services (or get someone to).
2. Find the bleeding: open clothing so you can see the wound.
3. **Firm, direct pressure** with gauze or a clean cloth, with both hands, and keep it up.
4. Deep wound in the neck, armpit or groin: **pack** it tightly with gauze, then press.
5. Life-threatening bleeding from an arm or leg: **tourniquet** 5–8 cm (2–3 in) above the wound, not on a joint. Tighten until the bleeding stops. **Note the time.** Do not loosen it; leave it for medical staff.
6. Keep the person warm and lying down.

Take a Stop the Bleed or first-aid class: practice matters more than reading.`,
  },
  {
    key: 'cpr', icon: '❤️', title: 'Hands-only CPR (adults)',
    body: `1. Check: does the person respond, and are they breathing normally? If not, **call emergency services** and get an AED if one is near.
2. Kneel beside them. Heel of one hand in the **center of the chest**, the other hand on top.
3. **Push hard and fast**: at least 5 cm (2 in) deep, **100–120 a minute** (the beat of "Stayin' Alive"). Let the chest come all the way back up.
4. Do not stop until help takes over, an AED tells you to, or the person starts breathing.
5. AED: turn it on and follow its voice prompts.

Children, infants and drowning victims need rescue breaths: take a CPR class.`,
  },
  {
    key: 'warning-signs', icon: '🚨', title: 'Stroke, heart attack, seizure, severe allergy',
    body: `**Stroke** (sudden): **F**ace droops on one side, **A**rm drifts down, **S**peech slurred or strange, **T**ime to call. Also sudden loss of balance or sight.
- Call emergency services at once, even if it passes. **Note when the person was last well**: treatment depends on it. No food, drink or medication.

**Heart attack**: pressure or pain in the chest that may spread to arm, neck, jaw or back; short breath, cold sweat, nausea. Some people, more often women, have no chest pain.
- Call **first**. Then sit and rest. Chewing one aspirin (300–325 mg) may help, unless allergic or told not to: ask the operator.

**Seizure**:
- Time it. Clear hard objects away, cushion the head, turn the person on their side. Do not hold them down and put **nothing in the mouth**. Stay until they are fully awake.
- Call if it lasts **more than 5 minutes**, a second one follows, they do not wake up or breathe well, they are hurt, pregnant or diabetic, or it happened in water.

**Severe allergic reaction** (anaphylaxis): swelling of face, lips or throat, trouble breathing, hives, faintness, minutes after food, a sting or a drug.
- **Epinephrine auto-injector right away**, then call. Antihistamines do not replace it.
- Lie down with legs raised (sit up if breathing is hard; on the left side if pregnant). Do not stand or walk, even if better.
- No improvement after **5 minutes**: use a second injector. Go to hospital even if the symptoms pass.`,
  },
  {
    key: 'chronic', icon: '💊', title: 'When regular care is interrupted',
    body: `Reminders for the first days. Ask your own care team **now** for a written emergency plan: it comes before anything here.

**Insulin**
- Keep it cool, but **never frozen**; do not use insulin that froze. Most vials and cartridges keep up to **28 days** between 15 and 30 °C (59–86 °F); some pens only 10 days. Check the leaflet.
- Insulin that got hotter loses strength. In an emergency it is better than none: test more often and replace it as soon as you can.
- With type 1 diabetes, **never stop insulin completely**, even if you eat less. Vomiting, deep fast breathing or confusion: emergency.

**Dialysis**
- Call your center first; ask which other center can take you.
- Until then, follow the emergency diet your clinic gave you. As a guide: very little fluid (about 500 mL / 2 cups a day), no salt or salt substitute, no high-potassium food (bananas, oranges, potatoes, tomatoes, beans).
- Short breath, swelling, weakness or an irregular heartbeat: go to hospital.

**Oxygen, CPAP, ventilator**
- Tell the power company and local emergency services that you depend on power. Keep oxygen **cylinders** as a backup for a concentrator and know how long they last.
- Oxygen makes everything burn faster: no candles, stoves or smoking near it.
- Know where to go before the battery is empty, and leave early.

**Daily medication**
- Do not stop heart, blood pressure, seizure, steroid or psychiatric medication on your own: stopping suddenly can be dangerous. Do not halve doses to make them last without asking a pharmacist or doctor.
- In many places a pharmacist can give an emergency refill: bring the bottle or the printed list.`,
  },
  {
    key: 'pfa', icon: '🫂', title: 'Helping someone in shock or distress',
    body: `**Look, listen, link** (World Health Organization). Anyone can do this.
1. **Look**: is it safe? Who needs medical help first? Who is alone, very upset, or a child?
2. **Listen**: say who you are, sit at their level, speak calmly. Ask what they need **now**. Let there be silence.
3. **Link**: water, warmth, a blanket, a place to sit. Help them reach family. Give facts you are sure of. Leave them with someone, not alone.

**Do not**: press them to tell what happened, say "I know how you feel" or "it could be worse", promise what you cannot keep, or pass on their story.

**Children**: keep them with their family. Tell them the truth in short sentences, what happens next, and that it is not their fault. Keep meals and bedtime regular. Limit the news.

**Yourself**: eat, sleep, take turns, talk to someone. Shaking, poor sleep and being on edge are common in the first weeks.

Get professional help if someone speaks of dying or hurting themselves or others, cannot care for themselves, or is no better after a few weeks. In immediate danger, stay with them and call emergency services.`,
  },
  {
    key: 'radiation', icon: '☢️', title: 'Radiation and fallout',
    body: `**Get inside, stay inside, stay tuned.**
1. After a nuclear flash or a radiation warning, get into the nearest solid building **within minutes**: brick or concrete, basement or the middle of the building, far from walls and roof. A car does not protect you.
2. Were you outside? Take off your **outer layer of clothing** (this can remove up to 90 % of the dust), bag it and put it away from people. Shower with soap or shampoo, without scrubbing; if you cannot, wipe skin and hair with a damp cloth. Do the same for pets.
3. Close windows and doors; turn off fans and air conditioning that draw outside air.
4. Stay in for at least **24 hours**, unless officials say otherwise or the building is on fire or falling down. Do not go out to fetch family: children are safer inside their school.
5. Eat and drink what was indoors or sealed. Listen to a battery radio.

**Why wait**: fallout fades fast. For every 7 times more hours, the radiation falls about 10 times: after 7 hours a tenth of the level at 1 hour, after 2 days about a hundredth. This is a rule of thumb, not a reason to leave without instructions.

**Potassium iodide** (KI) protects only the thyroid, only from radioactive iodine. Take it only when officials or a doctor say so, at the dose they give. Table salt does not replace it.`,
  },
  {
    key: 'chemical', icon: '🧪', title: 'Chemical release or toxic smoke',
    body: `Follow the official order: **some releases mean leave, others mean stay in**. Without instructions:
- **Outside**: move away at once, upwind and uphill of the source. If you cannot get clear quickly, go into a building.
- **Inside**: close windows and doors; turn off ventilation, air conditioning and fans. Go to a room with few windows, on a **higher floor** (many gases are heavier than air and sink), unlike for a storm or fallout.
- If told to, seal vents, door and windows with plastic and tape. A sealed room is for a few hours at most: open it when officials say the air is clear.
- **On your skin or clothes**: undress (cut off what goes over the head), bag it, rinse with plenty of water, then soap. Eyes: rinse 10 to 15 minutes.
- Call poison control or emergency services. Do not make anyone vomit.`,
  },
  {
    key: 'do-not', icon: '⛔', title: 'What not to do',
    body: `Common mistakes that hurt people:
- **Floodwater**: do not walk or drive through it. 15 cm (6 in) of fast water knocks an adult over; 30 cm (12 in) carries off a small car.
- **Generator, grill or camp stove indoors**: never, not even in an open garage.
- **Gas smell**: no switch, flame or phone inside. Leave, then call.
- **Downed wire**: stay at least 10 m (35 ft) away and keep others away. If one falls on your car, stay inside.
- **Snakebite**: do not cut, suck, ice or tie a tourniquet, and give no aspirin or ibuprofen. Keep still, remove rings, get to hospital.
- **Burn**: no ice, butter or toothpaste. Cool running water for **20 minutes**, then cover loosely.
- **Object stuck in a wound**: do not pull it out. Press around it.
- **Head, neck or back injury**: do not move the person unless they are in danger.
- **Grease fire**: no water. Lid on, heat off.
- **CPR**: do not hesitate because you are unsure of the pulse. Not responding and not breathing normally: start.
- **Fire**: do not go back in. Do not use the elevator.
- **Bleach**: never mix with ammonia, vinegar or another cleaner.
- **After a disaster**: do not sign or pay at the door, and do not throw out damaged things before you photograph them.`,
  },
  {
    key: 'lost', icon: '🌲', title: 'Lost or stranded',
    body: `**S.T.O.P.**: **S**top and sit down. **T**hink: when did you last know where you were? **O**bserve: landmarks, weather, daylight, what you carry. **P**lan before you take a step.
- **Stay put** if it is getting dark, you are hurt or tired, or someone knows your route. Do not leave a trail you are on.
- **Send your position**: call, then text the emergency number where that works, with coordinates. Then save the battery and keep it warm.
- **Be found**: three whistle blasts, bright cloth, a light, a clearing.
- **Stay warm and dry**: put on layers before you are cold, sit on your pack, get out of the wind.
- **Drink**: thirst comes long before hunger matters. Melt snow before drinking it.
- **In a car**: stay with it. In snow, clear the exhaust pipe, run the engine 10 minutes an hour, window slightly open. Tie something bright to the antenna.
- **Children**: stay by one tree, answer when searchers call your name.`,
  },
  {
    key: 'cold', icon: '🥶', title: 'Hypothermia and frostbite',
    body: `**Hypothermia** signs: shivering, exhaustion, confusion, fumbling hands, slurred speech, drowsiness. Infants: bright red cold skin, very low energy.
- Get them to a warm place and out of wet clothing.
- Warm the **center of the body first** (chest, neck, head, groin): dry blankets, skin-to-skin under covers.
- Warm sweet drinks only if they are fully alert; no alcohol.
- Below about 32 °C / 90 °F body temperature, or if they stop shivering or become unresponsive, it is an emergency: get medical help; CPR if they have no pulse.

**Frostbite** signs: numb skin that is white, grayish-yellow, firm or waxy.
- Get out of the cold. Do not rub it or use a heater, fire or heating pad on it.
- Warm it in **warm, not hot**, water (comfortable to an unaffected hand) or with body heat.
- Do not thaw it if it might freeze again before you reach shelter.`,
  },
  {
    key: 'heat', icon: '🥵', title: 'Heat exhaustion and heat stroke',
    body: `**Heat exhaustion**: heavy sweating, cold pale clammy skin, fast weak pulse, nausea, cramps, tiredness, dizziness, headache, fainting.
- Move to a cooler place, loosen clothing, cool wet cloths, sip water.
- Get medical help if they vomit, symptoms get worse, or last more than an hour.

**Heat stroke** (an emergency): body temperature 40 °C / 103 °F or higher; hot, red, dry or damp skin; fast strong pulse; headache, confusion, passing out.
- **Call emergency services.** Move them somewhere cooler and cool them with cool cloths or a cool bath.
- Do **not** give them anything to drink.

Check on older neighbors twice a day in a heatwave. Never leave anyone or a pet in a parked car.`,
  },
  {
    key: 'sanitation', icon: '🚽', title: 'Sanitation without running water',
    body: `- Do not flush if sewers may be broken (earthquake, flood) until officials say it is safe.
- **Bucket toilet**: line a bucket (or the toilet bowl) with two heavy trash bags. After each use add a scoop of cat litter, sawdust or ashes. Tie off and replace when a third full; store bags outside in a lidded bin.
- Keep urine separate if you can: it smells less and fills bags more slowly.
- **Wash hands** with soap and water, or hand sanitizer with at least 60 % alcohol, after the toilet and before food.
- Keep garbage sealed and away from the house to avoid flies and rats.
- Stock: heavy-duty bags, cat litter, toilet paper, wipes, gloves, bleach, hand sanitizer, a 5-gallon bucket with lid.`,
  },
  {
    key: 'utilities', icon: '🔧', title: 'Shutting off utilities',
    body: `- **Gas**: shut it off only if you smell gas, hear it hissing, or officials say to. At the meter, turn the valve a quarter turn so it is crosswise to the pipe (use a wrench). Leave the house; do not use switches, phones or flames near a leak. Only the gas company turns it back on.
- **Water**: know where the main valve is. Shut it off if pipes break or officials warn the water may be contaminated (that protects the water in your water heater).
- **Electricity**: shut off at the main breaker before flooding reaches outlets, or if you see sparks or smell burning. Turn off individual breakers first, then the main. Never stand in water to do it.
- Tape a tag with each location (and the tool needed) to the fridge and in this binder.`,
  },
  {
    key: 'signals', icon: '🆘', title: 'Signaling for help',
    body: `- **Three** of anything means distress: three whistle blasts, three fires in a triangle, three flashes.
- **SOS** in Morse: · · · — — — · · · (light, mirror, whistle, tapping).
- A whistle carries much farther than a voice and uses less energy.
- Ground-to-air signals (make them large, 3 m or more, contrasting): **V** = need help, **X** = need medical help, **→** = we went this way, **N** = no, **Y** = yes.
- A signal mirror can flash an aircraft tens of kilometers away: aim through the sighting hole or between two fingers.
- Leave a note where you were (date, time, who, where you went).`,
  },
  {
    key: 'knots', icon: '🪢', title: 'Five useful knots',
    body: `- **Bowline**: a fixed loop that will not slip or jam (rescue loop, tying to a ring). "The rabbit comes out of the hole, around the tree, back down the hole."
- **Clove hitch**: quickly ties a line to a post or pole. Two turns around the post, the second crossing over the first, end tucked under the second turn.
- **Taut-line hitch**: an adjustable loop that holds under load (tent and tarp guy lines). Two turns inside the loop, one outside, all around the standing line.
- **Trucker's hitch**: pulls a load tight with a 3:1 advantage (tie-downs, ridgelines). Make a loop in the line, pass the end around the anchor and back through the loop, pull tight, finish with two half hitches.
- **Sheet bend**: joins two ropes, even of different thickness. Bight in the thick rope; thin rope up through it, around behind both legs, and under itself.
Practice them until you can tie them in the dark.`,
  },
  {
    key: 'navigation', icon: '🧭', title: 'Navigating without a phone',
    body: `- Keep paper maps of your area and evacuation routes; mark meeting points on them.
- A compass points to **magnetic** north. Maps use **true** north. The difference is the declination printed on topographic maps (Field tools → Coordinates converts bearings).
- Measure your **pace count**: how many times your right foot touches the ground in 100 m on flat ground (often 60–70). Count it on the trail; you take more steps uphill and in the dark.
- Use "handrails": roads, rivers, power lines and ridges you can follow toward your goal.
- The sun rises roughly in the east and sets roughly in the west; at noon it is due south in the northern hemisphere (north in the southern).
- Write down MGRS or latitude/longitude of key places (Offline maps page): you can read them out over the radio.`,
  },
];

/** Minimal markdown for these cards (bold, lists) without extra dependencies. */
export function refHtml(md: string) {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const inline = (s: string) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  const out: string[] = [];
  let list: 'ul' | 'ol' | null = null;
  const close = () => { if (list) { out.push(`</${list}>`); list = null; } };
  for (const line of md.split('\n')) {
    const ul = line.match(/^- (.*)/), ol = line.match(/^\d+\. (.*)/);
    if (ul || ol) {
      const want = ul ? 'ul' : 'ol';
      if (list !== want) { close(); out.push(`<${want}>`); list = want; }
      out.push(`<li>${inline((ul || ol)![1])}</li>`);
    } else if (line.trim()) { close(); out.push(`<p>${inline(line)}</p>`); }
    else close();
  }
  close();
  return out.join('');
}

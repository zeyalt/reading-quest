// The Home banner message. It reacts to the time of day and what the reader has
// done today. The headline changes from day to day, and siblings get different
// lines on the same day. `hour` is 0–23 on the device clock.
function timeOfDay(hour: number) {
  if (hour >= 5 && hour < 12) {
    return {
      hello: 'Good morning ☀️',
      nudge: (day: number) => `A few pages with breakfast makes it day ${day}.`,
      start: 'Start the day with a few pages.',
      done: 'What a way to start the day!',
    }
  }
  if (hour >= 12 && hour < 17) {
    return {
      hello: 'Good afternoon 🌤️',
      nudge: (day: number) => `An afternoon read makes it day ${day}.`,
      start: 'A perfect afternoon for a story.',
      done: 'A great afternoon of reading!',
    }
  }
  if (hour >= 17 && hour < 21) {
    return {
      hello: 'Good evening 🌆',
      nudge: (day: number) => `Read before bed to reach day ${day}.`,
      start: 'A bedtime story would start a new streak.',
      done: 'What a lovely way to end the day!',
    }
  }
  return {
    hello: 'Night owl time 🌙',
    nudge: (day: number) => `Quick, a few pages for day ${day}, then sleep!`,
    start: 'One quick page, then off to dreamland.',
    done: 'Sweet dreams, reader!',
  }
}

export function greeting(name: string, streak: number, pagesToday: number, today: string, hour: number) {
  const time = timeOfDay(hour)
  const day = Math.floor(Date.parse(today) / 86_400_000)
  const offset = [...name].reduce((s, c) => s + c.charCodeAt(0), 0)
  const pick = (lines: string[]) => lines[(day + offset) % lines.length]

  if (pagesToday > 0) {
    const pages = `${pagesToday} page${pagesToday === 1 ? '' : 's'}`
    return {
      hello: time.hello,
      title: pick([
        `Awesome reading, ${name}!`,
        `You did it, ${name}!`,
        `Super reader ${name}!`,
        `High five, ${name}!`,
        `Brilliant work, ${name}!`,
        `You're on fire, ${name}!`,
        `Way to go, ${name}!`,
        `Story champion ${name}!`,
        `Look at you go, ${name}!`,
        `Quest complete, ${name}!`,
      ]),
      subtitle: pick([
        `${pages} read today. One more chapter?`,
        `${pages} today. What happens next?`,
        `You've turned ${pages} today. Brilliant!`,
        `${pages} in the bag. Keep exploring!`,
        `${pages} read. ${time.done}`,
      ]),
    }
  }
  if (streak > 0) {
    const next = streak + 1
    return {
      hello: time.hello,
      title: pick([
        `Keep it going, ${name}!`,
        `Don't stop now, ${name}!`,
        `Your story's waiting, ${name}!`,
        `What happens next, ${name}?`,
        `Back for more, ${name}?`,
        `The adventure continues, ${name}!`,
        `Ready for round ${next}, ${name}?`,
        `Your bookmark misses you, ${name}!`,
        `Time to turn the page, ${name}!`,
        `Keep that flame alive, ${name}!`,
      ]),
      subtitle: pick([
        time.nudge(next),
        `Read today to reach day ${next} of your streak.`,
        `A few pages makes it ${next} days in a row.`,
        `Day ${next} is worth ${next} points. Go get them!`,
        `Don't let your ${streak}-day streak slip away.`,
      ]),
    }
  }
  return {
    hello: time.hello,
    title: pick([
      `Ready for a story, ${name}?`,
      `Adventure awaits, ${name}!`,
      `What will you read, ${name}?`,
      `Open a new world, ${name}!`,
      `Pick a book, ${name}!`,
      `Let's discover something, ${name}!`,
      `Dragons or detectives, ${name}?`,
      `A new quest begins, ${name}!`,
      `Where to today, ${name}?`,
      `Story time, ${name}!`,
    ]),
    subtitle: pick([
      time.start,
      'Read a few pages to start a new streak.',
      'Today is a great day for day 1.',
      'Even one page gets your streak going.',
    ]),
  }
}

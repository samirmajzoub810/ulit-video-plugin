const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// Exact recorder events and approximate visual candidates share source time.
export function planCamera(events, shot) {
  const { id, sourceIn, sourceOut, at, duration, speed, focus } = shot;
  if (focus) return [{ id, ...focus, at: at + .2, hold: at + duration - .55, end: at + duration - .1 }];
  if (duration < 1.65) return [];
  const items = events.filter(event => event.at >= sourceIn && event.at < sourceOut);
  const toOutput = (time) => at + (time - sourceIn) / speed;
  const moves = [];
  for (const event of items) {
    if (!['click', 'click_candidate', 'typing'].includes(event.kind) || event.accepted === false ||
        ![event.x,event.y].every(value => Number.isFinite(value) && value >= 0 && value <= 1)) continue;
    const actionTime = toOutput(event.at);
    const start = Math.max(at + .07, actionTime - .38);
    const nextWide = items.find(item => item.at > event.at && ['scroll','navigation'].includes(item.kind));
    const limit = Math.min(at + duration - .10, nextWide ? toOutput(nextWide.at) : Infinity);
    const hold = Math.min(limit - .40, toOutput(Math.max(event.at, event.end ?? event.at)) + .73);
    if (hold < start + .68 || hold < actionTime + .18) continue;
    const last = moves.at(-1);
    if (last && start < last.end + .42) {
      if (distance(last,event) < .14) {
        last.hold = Math.max(last.hold,hold);
        last.end = Math.max(last.end,hold + .40);
      }
      continue;
    }
    moves.push({id,x:event.x,y:event.y,scale:event.kind === 'typing' ? 1.24 : 1.32,
                at:start,hold,end:hold + .40});
  }
  return moves;
}

// Authored keys use source seconds and normalized centers, including at cuts.
export function planCameraPath(keys, shot) {
  if (!Array.isArray(keys) || keys.length < 2) throw new Error(shot.id + ' camera needs at least two keys');
  let previous = -Infinity;
  const result = keys.map(({at, x, y, scale}) => {
    if (![at,x,y,scale].every(Number.isFinite) || at <= previous || at < shot.sourceIn ||
        at > shot.sourceOut || x < 0 || x > 1 || y < 0 || y > 1 || scale < 1 || scale > 3) {
      throw new Error('Invalid camera key on ' + shot.id);
    }
    previous = at;
    return {at:Math.min(shot.at + shot.duration, shot.at + (at - shot.sourceIn) / shot.speed), x, y, scale};
  });
  if (keys[0].at !== shot.sourceIn || keys.at(-1).at !== shot.sourceOut) {
    throw new Error(shot.id + ' camera keys must cover the complete source segment');
  }
  for (let i = 1; i < result.length; i++) {
    if (result[i].at <= result[i - 1].at) {
      throw new Error(shot.id + ' camera keys collapse at the output boundary');
    }
  }
  return result;
}

// Automatic candidates use the same camera representation as authored paths.
export function automaticCameraPath(events, shot) {
  const moves = planCamera(events, shot);
  const wide = {x: .5, y: .5, scale: 1};
  const keys = [{at: shot.at, ...wide}];
  for (const move of moves) {
    const target = {x: move.x, y: move.y, scale: move.scale};
    const arrive = Math.min(move.at + .45, move.hold);
    if (move.at > keys.at(-1).at) keys.push({at: move.at, ...wide});
    if (arrive > keys.at(-1).at) keys.push({at: arrive, ...target});
    if (move.hold > keys.at(-1).at) keys.push({at: move.hold, ...target});
    if (move.end > keys.at(-1).at) keys.push({at: move.end, ...wide});
  }
  const end = shot.at + shot.duration;
  if (end > keys.at(-1).at) keys.push({at: end, ...wide});
  return keys;
}

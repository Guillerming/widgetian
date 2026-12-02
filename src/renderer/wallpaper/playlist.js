/** Draw without replacement. A reshuffle avoids immediately repeating the last file. */
export const mediaOrder = (files, shuffle, previous, random = Math.random) => {
  const ordered = [...files];
  if (!shuffle) return ordered;
  for (let index = ordered.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [ordered[index], ordered[other]] = [ordered[other], ordered[index]];
  }
  if (ordered.length > 1 && ordered[0] === previous) ordered.push(ordered.shift());
  return ordered;
};

// Finds prices that can't be real, such as the 99,999 some shops use as a placeholder. A price is
// rejected if it is under 40% or over 250% of the middle price of the other shops. This needs at
// least two other shops, because with fewer we can't tell which price is wrong.
export function oddPrices(offers, rates) {
  const inr = (offer) => offer.price / rates[offer.currency];
  return offers.filter((offer) => {
    const others = offers.filter((o) => o !== offer).map(inr).sort((a, b) => a - b);
    if (others.length < 2) return false;
    const half = Math.floor(others.length / 2);
    const middle = others.length % 2 ? others[half] : (others[half - 1] + others[half]) / 2;
    return inr(offer) < middle * 0.4 || inr(offer) > middle * 2.5;
  });
}

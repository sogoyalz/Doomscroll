/**
 * The word lists still speak the 22 old topics, where education and careers
 * were one. Rules and model are compared on those, or no rule could ever be
 * right about either. Health, lifestyle and culture have no old topic, so a
 * rule that names anything there is wrong.
 */
const OLD = {
  education: 'learning', careers: 'learning', 'film-tv': 'entertainment', celebrity: 'entertainment', 'everyday-humour': 'comedy',
  technology: 'tech', 'pets-nature': 'pets',
};
export const merged = (topic) => OLD[topic] ?? topic;

// The Lead Magnet Gradeometer scoring framework.
//
// This file is the methodology: the AI only places an idea on these levels and cites research; ShowUpp does the maths.
// Weights must add up to 100. Each criterion has five levels, 0 to 4. A criterion earns weight x level / 4 points.
//
// DRAFT: the weights are the proposal in the project quote, and the level wording below is a starting draft written for
// Zoe to replace with her own definitions. Change the text and weights here; nothing else needs to change.
// Raise FRAMEWORK_VERSION whenever the wording or weights change, so saved grades show which version scored them.
// Members read the questions and level wording, so they are in simple, everyday British English (Zoe's wording).

const FRAMEWORK_VERSION = 'draft-2';

const CRITERIA = [
  {
    key: 'demand', name: 'Audience demand', weight: 20,
    question: 'Are people looking for this information?',
    measures: 'How many people are actively searching for and asking about this problem',
    evidence: 'Search data, Trends, Reddit, forums, YouTube',
    levels: [
      'We found no sign that people search for or talk about this problem.',
      'We found only a few mentions. People rarely search for or talk about this.',
      'A steady number of people search for or ask about this, in one or two places.',
      'Lots of people search for and ask about this, in several places.',
      'This is one of the things people ask about most, almost everywhere we looked, and interest is steady or growing.'
    ]
  },
  {
    key: 'problem', name: 'Problem it solves', weight: 15,
    question: 'Does it help your audience solve a problem?',
    measures: 'Whether it tackles a real, specific struggle the audience names',
    evidence: 'Audience questions and pain points',
    levels: [
      'It does not solve a clear problem, or it solves one your audience does not talk about.',
      'The problem is broad or vague, like "grow your business", rather than something specific.',
      'It solves a real problem, but only in general terms, or only partly matches what people say.',
      'It solves a specific problem your audience talks about, in words close to their own.',
      'It fully solves a specific, painful problem your audience talks about often.'
    ]
  },
  {
    key: 'urgency', name: 'Urgency', weight: 10,
    question: 'Is this something your audience needs help with now?',
    measures: 'Whether the audience needs this now rather than someday',
    evidence: 'Wording of questions, Trends direction, seasonality',
    levels: [
      'It is nice to have, but there is no reason to use it soon.',
      'It could be useful one day, but there is little sign people need it now.',
      'There is some reason to act, or it matters at certain times, but it is not pressing.',
      'People show they need this soon, for example a deadline, frustration or growing interest.',
      'People are stuck right now and are asking for help straight away.'
    ]
  },
  {
    key: 'relevance', name: 'Relevance to the audience', weight: 10,
    question: 'Is it right for the people you want to attract?',
    measures: 'How closely it fits this ideal client, not a general audience',
    evidence: 'Business details and audience research',
    levels: [
      'It is aimed at different people from the ones you want to attract.',
      'It is general and could be for almost anyone.',
      'It suits your wider area, but not your ideal client in particular.',
      'It is clearly made for your ideal client and their situation.',
      'It feels made for exactly your ideal client, in their words and at their stage.'
    ]
  },
  {
    key: 'value', name: 'Perceived value', weight: 15,
    question: 'Does it offer enough value for someone to give you their email address?',
    measures: 'Whether the promised result feels worth giving an email address for',
    evidence: 'Promise and format against competitor offers',
    levels: [
      'It does not promise a clear result.',
      'The result is small or vague, and people can already find it for free.',
      'The result is useful, but similar to what people can easily find for free.',
      'It promises a clear, specific result that feels worth signing up for.',
      'It promises a quick, specific win that people would happily give their email address for, and it goes further than similar offers.'
    ]
  },
  {
    key: 'differentiation', name: 'Differentiation', weight: 10,
    question: 'Is it different from what\'s already out there?',
    measures: 'How it stands apart from lead magnets already on offer',
    evidence: 'Competitor research',
    levels: [
      'It is almost the same as several lead magnets already out there.',
      'It is similar to what is already out there, with only small differences.',
      'It has something fresh about it, but there is a lot of similar competition.',
      'It takes a clear angle that few others take.',
      'It offers something none of the similar lead magnets we found offer.'
    ]
  },
  {
    key: 'title', name: 'Title and appeal', weight: 10,
    question: 'Would the title make someone want to download it?',
    measures: "Whether the title is clear, specific and uses the audience's own words",
    evidence: 'Title against the words found in research',
    levels: [
      'The title is unclear. People cannot tell what it is or who it is for.',
      'The title is clear but plain, and does not promise anything.',
      'The title is clear and makes a promise, but does not use the words your audience uses.',
      'The title is clear, specific and close to how your audience describes the problem.',
      'The title is specific, promises a clear benefit and uses your audience\'s own words, giving people a strong reason to download it now.'
    ]
  },
  {
    key: 'alignment', name: 'Alignment with the offer', weight: 10,
    question: 'Could it help you attract people who might buy from you?',
    measures: "How naturally it leads to the member's product or service",
    evidence: 'Business details',
    levels: [
      'It has nothing to do with what you sell.',
      'It is loosely linked to what you sell, but the next step to buying is unclear.',
      'It is linked to what you sell, but you would need to explain how one leads to the other.',
      'It leads naturally to what you sell as the obvious next step.',
      'It solves the first part of the exact problem you help with, so buying from you is the natural next step.'
    ]
  }
];

const FORMATS = ['Checklist', 'Guide or ebook', 'Cheat sheet', 'Template', 'Workbook', 'Swipe file', 'Quiz or assessment', 'Calculator or tool', 'Mini course', 'Email course', 'Challenge', 'Webinar or masterclass', 'Video training', 'Other'];

function validateFramework(criteria = CRITERIA) {
  const total = criteria.reduce((sum, criterion) => sum + criterion.weight, 0);
  if (total !== 100) throw new Error(`Gradeometer weights add up to ${total}, not 100`);
  for (const criterion of criteria) {
    if (!Array.isArray(criterion.levels) || criterion.levels.length !== 5) throw new Error(`${criterion.name} needs exactly 5 level definitions (0 to 4)`);
  }
}

validateFramework();

module.exports = { FRAMEWORK_VERSION, CRITERIA, FORMATS, validateFramework };

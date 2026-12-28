// The Lead Magnet Gradeometer scoring framework.
//
// This file is the methodology: the AI only places an idea on these levels and cites research; ShowUpp does the maths.
// Weights must add up to 100. Each criterion has five levels, 0 to 4. A criterion earns weight x level / 4 points.
//
// DRAFT: the weights are the proposal in the project quote, and the level wording below is a starting draft written for
// Zoe to replace with her own definitions. Change the text and weights here; nothing else needs to change.
// Raise FRAMEWORK_VERSION whenever the wording or weights change, so saved grades show which version scored them.

const FRAMEWORK_VERSION = 'draft-1';

const CRITERIA = [
  {
    key: 'demand', name: 'Audience demand', weight: 20,
    measures: 'How many people are actively searching for and asking about this problem',
    evidence: 'Search data, Trends, Reddit, forums, YouTube',
    levels: [
      'No sign in the research that the audience searches for or talks about this problem.',
      'A few scattered mentions; the problem is rarely searched for or discussed.',
      'A steady number of searches or questions, from one or two sources.',
      'Clearly and repeatedly searched for or asked about across several sources.',
      'One of the most-asked problems in the research, across most sources, with interest steady or rising.'
    ]
  },
  {
    key: 'problem', name: 'Problem it solves', weight: 15,
    measures: 'Whether it tackles a real, specific struggle the audience names',
    evidence: 'Audience questions and pain points',
    levels: [
      'No clear problem, or one the audience does not describe having.',
      'A broad or vague problem ("grow your business") rather than a specific struggle.',
      'A real problem, but described in general terms or only partly matching what the audience says.',
      'A specific struggle the audience names, described close to their own words.',
      'A specific, painful struggle the audience names often, solved in a clear and complete way.'
    ]
  },
  {
    key: 'urgency', name: 'Urgency', weight: 10,
    measures: 'Whether the audience needs this now rather than someday',
    evidence: 'Wording of questions, Trends direction, seasonality',
    levels: [
      'A nice-to-have with no reason to act soon.',
      'Useful someday; little sign the audience needs it now.',
      'Some pressure to act, or tied to a recurring moment, but not pressing.',
      'The audience shows they need this soon (deadlines, frustration, rising interest).',
      'An immediate, pressing need: people are stuck now and asking for help right away.'
    ]
  },
  {
    key: 'relevance', name: 'Relevance to the audience', weight: 10,
    measures: 'How closely it fits this ideal client, not a general audience',
    evidence: 'Business details and audience research',
    levels: [
      'Aimed at a different audience from the ideal client.',
      'Generic: could be for almost anyone.',
      'Fits the broad niche but not this ideal client specifically.',
      'Clearly made for this ideal client and their situation.',
      'Feels made for exactly this ideal client, in their words, at their stage.'
    ]
  },
  {
    key: 'value', name: 'Perceived value', weight: 15,
    measures: 'Whether the promised result feels worth giving an email address for',
    evidence: 'Promise and format against competitor offers',
    levels: [
      'No clear result is promised.',
      'A small or vague result that free content already gives away.',
      'A useful result, but similar to what is easy to find for free.',
      'A clear, specific result that feels worth signing up for.',
      'A specific, quick win the audience would happily trade an email address for, beyond what competitors offer.'
    ]
  },
  {
    key: 'differentiation', name: 'Differentiation', weight: 10,
    measures: 'How it stands apart from lead magnets already on offer',
    evidence: 'Competitor research',
    levels: [
      'Near-identical to several offers already available.',
      'Similar to existing offers, with only small differences.',
      'Some fresh angle, format or audience focus, but crowded.',
      'A clear angle that few existing offers take.',
      'Fills a gap that none of the existing offers found in the research fills.'
    ]
  },
  {
    key: 'title', name: 'Title and appeal', weight: 10,
    measures: "Whether the title is clear, specific and uses the audience's own words",
    evidence: 'Title against the words found in research',
    levels: [
      'Unclear: a reader cannot tell what it is or who it is for.',
      'Clear but generic, with no promise or hook.',
      'Clear with a promise, but not in the audience\'s own words.',
      'Clear, specific and close to how the audience describes the problem.',
      'Specific, benefit-led and in the audience\'s own words, with a strong reason to click now.'
    ]
  },
  {
    key: 'alignment', name: 'Alignment with the offer', weight: 10,
    measures: "How naturally it leads to the member's product or service",
    evidence: 'Business details',
    levels: [
      'Unrelated to the product or service.',
      'Loosely related; the next step to the offer is unclear.',
      'Related, but the step from this to the offer needs explaining.',
      'Leads naturally to the offer as the obvious next step.',
      'Solves the first step of the exact problem the offer solves, so buying is the natural continuation.'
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

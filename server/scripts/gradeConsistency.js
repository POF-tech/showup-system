// Gradeometer consistency test: grades each sample lead magnet 3 times against the same research and reports how far
// the scores spread. Run before launch and after any change to the framework:
//
//   npm run grade-consistency               (all 20 samples)
//   npm run grade-consistency -- 3          (first 3 samples, for a quick check)
//
// This calls the real research sources and the Anthropic API, so it costs money: roughly one research run and three
// scoring requests per sample. It does not touch the database; research is held in memory for the run.
const { researchAudience, researchMarket, memoryCache } = require('../src/services/research');
const { gradeLeadMagnet } = require('../src/routes/leadMagnets');
const config = require('../src/config');

const RUNS = 3;
const SAMPLES = [
  ['Business coaching', 'New online coaches with their first 5 clients', '1:1 coaching programme', 'The 7-Day Client Onboarding Checklist', 'Checklist', 'Messy first week with new clients', 'A calm, professional first week'],
  ['Postnatal fitness', 'First-time mums 3-12 months after birth', 'Online postnatal fitness programme', '10-Minute Core Rebuild Plan', 'Video training', 'Weak core and back pain after pregnancy', 'A safe 10-minute daily routine'],
  ['Wedding photography', 'Couples planning a UK wedding next year', 'Wedding photography packages', 'The Wedding Day Timeline Template', 'Template', 'Not knowing how long each part of the day takes', 'A realistic timeline for the whole day'],
  ['Bookkeeping', 'Sole traders filing their first tax return', 'Monthly bookkeeping service', 'Self Assessment Survival Guide', 'Guide or ebook', 'Confusion and panic about the first tax return', 'Filing on time without stress'],
  ['Dog training', 'Owners of new puppies', 'Puppy training classes', 'Puppy Toilet Training in 7 Days', 'Email course', 'Accidents in the house', 'A puppy that goes outside'],
  ['Interior design', 'Renters who cannot paint or drill', 'Online design consultations', 'The Renter-Friendly Makeover Checklist', 'Checklist', 'Bland rented homes they cannot change', 'A home that feels like theirs'],
  ['Career coaching', 'Mid-career professionals wanting to change field', 'Career change coaching programme', 'Which Career Fits You? Quiz', 'Quiz or assessment', 'Not knowing what to switch to', 'A shortlist of careers that fit'],
  ['Nutrition', 'Busy parents cooking for fussy children', 'Family meal plan membership', '5 Dinners Fussy Kids Actually Eat', 'Cheat sheet', 'Cooking several meals every night', 'One dinner the whole family eats'],
  ['Social media marketing', 'Local cafe and restaurant owners', 'Done-for-you social media management', '30 Days of Instagram Post Ideas for Cafes', 'Swipe file', 'Not knowing what to post', 'A month of posts planned'],
  ['Copywriting', 'Coaches writing their own sales pages', 'Sales page copywriting', 'Sales Page Template for Coaches', 'Template', 'Sales pages that do not convert', 'A sales page structure that sells'],
  ['Personal finance', 'Couples in their 20s saving for a first home', 'Money coaching sessions', 'House Deposit Savings Calculator', 'Calculator or tool', 'Not knowing how long saving will take', 'A clear savings plan and date'],
  ['Yoga', 'Office workers with desk-related back pain', 'Online yoga membership', '5-Day Desk Stretch Challenge', 'Challenge', 'Stiff back and neck from sitting', 'Less pain in five days'],
  ['Web design', 'Tradespeople without a website', 'Website design packages', 'What Your Trade Website Needs: Checklist', 'Checklist', 'Losing jobs to competitors with websites', 'A website plan that wins enquiries'],
  ['Life coaching', 'Women returning to work after a career break', 'Return-to-work coaching', 'Confidence Comeback Workbook', 'Workbook', 'Low confidence about going back to work', 'A clear plan and renewed confidence'],
  ['Language tutoring', 'Adults learning Spanish for travel', 'Online Spanish lessons', 'Travel Spanish Phrase Cheat Sheet', 'Cheat sheet', 'Freezing when trying to speak on holiday', 'Confident basic conversations'],
  ['Etsy shop coaching', 'Crafters starting an Etsy shop', 'Etsy growth mentoring', 'Etsy SEO Masterclass', 'Webinar or masterclass', 'Listings nobody finds', 'Listings that show up in search'],
  ['Mortgage broking', 'First-time buyers in the UK', 'Mortgage advice', 'First-Time Buyer Mortgage Guide', 'Guide or ebook', 'Not understanding how mortgages work', 'Knowing what they can borrow and how'],
  ['Productivity coaching', 'Freelancers juggling several clients', 'Productivity coaching', 'The Freelancer Weekly Planner', 'Template', 'Missed deadlines and long hours', 'A week planned in 20 minutes'],
  ['Skincare', 'Women in their 40s with changing skin', 'Skincare consultations', 'Skin Type Quiz for Your 40s', 'Quiz or assessment', 'Products that no longer work', 'A routine that suits their skin now'],
  ['Podcast production', 'Coaches who want to start a podcast', 'Podcast editing and launch service', 'Podcast Launch Mini Course', 'Mini course', 'Not knowing where to start', 'A launched podcast with three episodes']
].map(([niche, audience, product, title, format, problem, promise]) => ({ business: { niche, audience, product, offer: '', pains: problem }, leadMagnet: { title, format, problem, promise, leadsTo: product } }));

async function main() {
  config.validateConfig({ requireAi: true });
  const count = Math.min(SAMPLES.length, Number(process.argv[2]) || SAMPLES.length);
  const cache = memoryCache();
  const rows = [];
  for (const sample of SAMPLES.slice(0, count)) {
    // Research once per sample, then score it RUNS times against that same research.
    const audience = await researchAudience({ business: sample.business, topic: `${sample.leadMagnet.title}. ${sample.leadMagnet.problem}` }, { cache });
    const market = await researchMarket(sample, { cache });
    const scores = [];
    for (let run = 0; run < RUNS; run += 1) {
      const { grade } = await gradeLeadMagnet(sample, { research: async () => audience, market: async () => market });
      scores.push(grade.score);
    }
    const spread = Math.max(...scores) - Math.min(...scores);
    rows.push({ title: sample.leadMagnet.title, scores: scores.join(', '), spread, findings: audience.findings.length, competitors: market.leadMagnets.length });
    console.log(`${sample.leadMagnet.title}: ${scores.join(', ')} (spread ${spread})`);
  }
  console.table(rows);
  const spreads = rows.map((row) => row.spread);
  console.log(`Average spread: ${(spreads.reduce((a, b) => a + b, 0) / spreads.length).toFixed(1)} points. Largest: ${Math.max(...spreads)}. Samples within 5 points: ${spreads.filter((s) => s <= 5).length} of ${spreads.length}.`);
}

// Runs only when started directly, never when loaded by another file (it calls paid services).
if (require.main === module) main().catch((error) => { console.error(error.message); process.exitCode = 1; });

module.exports = { SAMPLES };

const { CRITERIA, FORMATS, FRAMEWORK_VERSION } = require('./framework');

const clip = (value, max = 300) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);
const strings = (value, max, length = 300) => (Array.isArray(value) ? value : []).map((item) => clip(item, length)).filter(Boolean).slice(0, max);

// What the AI sees: the framework with every level written out, the idea, and the research with ids it must cite.
function buildScoringPrompt({ business, leadMagnet, audience, market }) {
  const framework = CRITERIA.map((criterion) => ({
    key: criterion.key, name: criterion.name, question: criterion.question, measures: criterion.measures, mainEvidence: criterion.evidence,
    levels: Object.fromEntries(criterion.levels.map((text, level) => [level, text]))
  }));
  const findings = audience.findings.map((item) => ({ id: item.id, source: item.source, text: item.text, ...(item.meta?.comments ? { comments: item.meta.comments } : {}) }));
  const competitors = market.leadMagnets.map(({ id, title, format, offeredBy, problem, positioning }) => ({ id, title, format, offeredBy, problem, positioning }));
  return `You assess lead magnet ideas against a fixed scoring framework, using only the research supplied. Return valid JSON only, with no commentary.

Business: ${JSON.stringify({ niche: business.niche, idealClient: business.audience, offer: business.product, helpsWith: business.offer, painPoints: business.pains })}
Lead magnet idea: ${JSON.stringify(leadMagnet)}

Audience research (findings people posted or searched, with ids): ${JSON.stringify(findings)}
Search interest over 12 months: ${audience.trend ? `${audience.trend.direction} for "${audience.trend.phrase}"` : 'not available'}
Competitor research (lead magnets already offered, with ids): ${JSON.stringify(competitors)}

Framework: ${JSON.stringify(framework)}

How to write: the member is a business owner, not a marketer, and may never have made a lead magnet. Write every reason, recommendation, gap, summary and concept like a friendly marketing coach sitting with them: simple, everyday British English and British spelling, short sentences, and no marketing jargon (for example say "who it is for" not "target persona", "stand out" not "differentiate", "what it promises" not "value proposition", "sign-ups" not "conversions", and never use "funnel", "CTA", "ICP", "positioning" or "leverage"). Say plainly why each area got its level and exactly what to do about it, and mention what the research found (for example "lots of people on Reddit ask..."), so none of the detail is lost.

Rules:
- For every criterion, choose the one level (0 to 4) whose definition best matches the evidence. Do not calculate a score.
- Cite the ids of the findings or competitor offers that support each level. If there is little evidence for a criterion, choose a lower level and say so in the reason.
- Never invent research, statistics or offers that are not listed above.
- "answered": ids of audience findings this idea directly helps with. "missed": ids of frequently raised findings close to this topic that it does not cover.
- Recommendations must each name the criterion key they would improve.
- Alternative titles must use words the audience used in the findings.
- "concept" pulls the research together into the one lead magnet you would recommend making instead: a title in the audience's words, the best format, its key benefit in one sentence, its contents, and one sentence on why the research supports it. It may keep what already works in the idea. It must fix the weakest criteria and fill a gap no competitor fills.
- Allowed formats: ${JSON.stringify(FORMATS)}.

Format: {"criteria":[{"key":"demand","level":3,"reason":"<one or two plain sentences on why, with what the research found>","evidence":["a4","a9"]}],"answered":["a4"],"missed":["a12"],"gaps":["<something people need that none of the similar lead magnets gives them, in plain words>"],"recommendations":[{"criterion":"title","text":"<one specific thing to change and why it will help, in plain words>"}],"alternativeTitles":["..."],"alternativeFormats":[{"format":"Checklist","why":"<one sentence>"}],"recommendedContents":["<section or step the lead magnet should cover>"],"concept":{"title":"...","format":"Checklist","benefit":"<the key result for the reader, one sentence>","contents":["..."],"why":"<one sentence on the research behind it>"},"summary":"<one sentence verdict>"}
Give 8 criteria, 3 recommendations, 5 alternative titles, up to 3 alternative formats, 5 to 8 recommended contents, and one concept with 5 to 8 contents.`;
}

// The points are calculated here, never taken from the AI: weight x level / 4, with the level clamped to 0-4.
function computeScore(levels) {
  const breakdown = CRITERIA.map((criterion) => {
    const raw = Number(levels[criterion.key]);
    const level = Number.isFinite(raw) ? Math.min(4, Math.max(0, Math.round(raw))) : 0;
    return { key: criterion.key, name: criterion.name, weight: criterion.weight, level, points: (criterion.weight * level) / 4 };
  });
  return { breakdown, total: Math.round(breakdown.reduce((sum, item) => sum + item.points, 0)) };
}

// How much research the score stands on. Low confidence is shown to the member instead of a precise-looking number.
function confidenceFor(audience, market) {
  const workingSources = audience.sources.filter((source) => source.status === 'ok' && source.count > 0).length;
  const findings = audience.findings.length;
  const competitors = market.leadMagnets.length;
  if (findings >= 25 && workingSources >= 3 && competitors >= 3) return 'high';
  if (findings >= 10 && workingSources >= 2) return 'medium';
  return 'low';
}

// The one recommended lead magnet. Without a usable title it is left out, and the results page builds one from the
// alternatives instead (older grades have no concept either).
function buildConcept(value, fallbackFormat) {
  if (!value || typeof value !== 'object') return null;
  const title = clip(value.title, 200);
  if (!title) return null;
  return {
    title,
    format: FORMATS.includes(value.format) ? value.format : fallbackFormat,
    benefit: clip(value.benefit, 300),
    contents: strings(value.contents, 8, 300),
    why: clip(value.why, 400)
  };
}

// Turns the AI's answer into a checked result. Unknown ids are dropped, so every citation points at saved research.
function buildGrade(aiResult, { audience, market, leadMagnet = {} }) {
  const result = aiResult && typeof aiResult === 'object' ? aiResult : {};
  const findingsById = new Map(audience.findings.map((item) => [item.id, item]));
  const competitorsById = new Map(market.leadMagnets.map((item) => [item.id, item]));
  const known = (id) => findingsById.has(id) || competitorsById.has(id);
  const byKey = new Map((Array.isArray(result.criteria) ? result.criteria : []).filter((item) => item && typeof item === 'object').map((item) => [item.key, item]));
  const missing = CRITERIA.filter((criterion) => !byKey.has(criterion.key));
  if (missing.length > 2) {
    const error = new Error('The assessment came back incomplete. Please try again.');
    error.statusCode = 502;
    throw error;
  }
  const score = computeScore(Object.fromEntries(CRITERIA.map((criterion) => [criterion.key, byKey.get(criterion.key)?.level])));
  const criteria = score.breakdown.map((item) => {
    const answer = byKey.get(item.key) || {};
    return { ...item, reason: clip(answer.reason, 600) || 'No assessment was returned for this criterion, so it scored 0.', evidence: strings(answer.evidence, 8, 10).filter(known) };
  });
  const finding = (id) => { const item = findingsById.get(id); return item ? { id, text: item.text, source: item.source, url: item.url } : null; };
  const criterionKeys = new Set(CRITERIA.map((criterion) => criterion.key));
  return {
    frameworkVersion: FRAMEWORK_VERSION,
    score: score.total,
    confidence: confidenceFor(audience, market),
    summary: clip(result.summary, 300),
    criteria,
    answered: strings(result.answered, 12, 10).map(finding).filter(Boolean),
    missed: strings(result.missed, 12, 10).map(finding).filter(Boolean),
    gaps: strings(result.gaps, 5),
    recommendations: (Array.isArray(result.recommendations) ? result.recommendations : []).filter((item) => item && criterionKeys.has(item.criterion) && clip(item.text))
      .slice(0, 3).map((item) => ({ criterion: item.criterion, text: clip(item.text, 500) })),
    alternativeTitles: strings(result.alternativeTitles, 5, 200),
    alternativeFormats: (Array.isArray(result.alternativeFormats) ? result.alternativeFormats : []).filter((item) => item && FORMATS.includes(item.format))
      .slice(0, 3).map((item) => ({ format: item.format, why: clip(item.why, 300) })),
    recommendedContents: strings(result.recommendedContents, 8, 300),
    concept: buildConcept(result.concept, FORMATS.includes(leadMagnet.format) ? leadMagnet.format : 'Other')
  };
}

module.exports = { buildScoringPrompt, computeScore, confidenceFor, buildGrade };

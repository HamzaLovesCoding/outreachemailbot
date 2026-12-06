export const INITIAL_SUBJECT =
  "Sponsor GrandHacks, a free student hackathon in San Francisco";

export const FOLLOW_UP_SUBJECT =
  "Re: Sponsor GrandHacks, a free student hackathon in San Francisco";

/** One sentence matched to what this kind of business is best placed to give. */
function askLine(ask: string): string {
  if (/food/i.test(ask))
    return "Since 200+ students will be with us overnight, a food or drink donation for one of our meals would make a huge difference.";
  if (/hardware/i.test(ask))
    return "Hardware like microcontrollers, sensors or other parts would go straight into students' projects.";
  if (/grant/i.test(ask))
    return "A grant of any size would help us keep the event free for every student.";
  if (/credits/i.test(ask))
    return "Cash, cloud or API credits, or prizes for the winning teams would all help, and your team would be in front of 200+ student builders.";
  return "";
}

export function initialBody(
  businessName: string,
  senderName: string,
  senderContact: string,
  ask = "",
): string {
  const tailored = askLine(ask);
  return `Hello ${businessName} team,

My name is ${senderName}, and I'm one of the high school students organizing GrandHacks, a free overnight hackathon for middle and high school students in San Francisco on June 12-13, 2027. I'm reaching out to ask if ${businessName} would consider sponsoring the event.

Over one night, 200+ students will team up to build software and hardware projects, many of them for the first time. The event is free for every student, so we rely on sponsors to cover the venue, meals, hardware and prizes.

We have four sponsorship tiers, and every tier is negotiable. If cash isn't a fit, we also welcome in-kind support like food, hardware, cloud credits or swag through our Bridge Builders program. Our sponsorship packet is attached with the details.
${tailored ? `
${tailored}
` : ""}
Any support helps, and I'm happy to answer questions or set up a quick call.

Best,
${senderName}
GrandHacks
${senderContact}`;
}

export function followUpBody(businessName: string, senderName: string): string {
  return `Hi ${businessName} team,

Just following up in case my note below got buried. We'd still love to have ${businessName} as a sponsor for GrandHacks this June, in cash or in kind. Happy to answer any questions or send more details.

Thank you for considering it!

Best,
${senderName}
GrandHacks`;
}

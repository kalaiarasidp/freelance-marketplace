import type { AllowedCategory, AllowedSkill } from './constants/skills';

interface Brief {
  title: string;
  suffix?: string;
  description: string;
  skills: AllowedSkill[];
}

const briefs: Record<AllowedCategory, Brief[]> = {
  'writing-translation': [
    { title: 'Tell the story behind', description: 'We have an interview with our founder and a pile of old photographs. Could you turn them into a warm, 500-word About page?', skills: ['content-writing', 'editing'] },
    { title: 'Translate the visitor guide for', description: 'Our English guide is ready. We need a Tamil edition that sounds natural to local readers, with place names checked before print.', skills: ['translation', 'proofreading'] },
  ],
  'graphic-design': [
    { title: 'Illustrate a postcard set for', description: 'We want three small scenes that visitors can take home. Please send pencil sketches first and supply print-ready artwork once we agree on a direction.', skills: ['illustration', 'typography'] },
    { title: 'Give the signs at', suffix: ' a fresh look', description: 'Our signs are hard to read from the street. We need a clear wordmark and a layout that also works on a small window sticker.', skills: ['branding', 'logo-design'] },
  ],
  marketing: [
    { title: 'Plan a month of Instagram stories for', description: 'We have a folder of behind-the-scenes photos. Pick the strongest ones, write captions and put together a four-week posting calendar.', skills: ['social-media', 'copywriting'] },
    { title: 'Write a welcome email for new members of', description: 'People keep asking what to do after signing up. Help us write a friendly first email with directions, opening times and a reason to come back.', skills: ['email-marketing', 'copywriting'] },
  ],
  'video-audio': [
    { title: 'Cut a one-minute film about', description: 'We filmed our opening weekend on two phones. Find the best moments and add English captions for people watching without sound.', skills: ['video-editing', 'subtitling'] },
    { title: 'Edit a podcast recorded at', description: 'Two guests shared a microphone in a busy room. Balance their voices, trim the pauses and mix in our short opening theme.', skills: ['podcast-editing', 'sound-design'] },
  ],
  photography: [
    { title: 'Photograph opening night at', description: 'We would love candid portraits and wide shots of the space. Please share a selection of 25 edited photos for our newsletter.', skills: ['event-photography', 'photo-editing'] },
    { title: 'Retouch the photo archive for', description: 'We have 40 indoor photos taken under mixed lighting. Please correct the colours and export a consistent set for print and web.', skills: ['lightroom', 'photo-editing'] },
  ],
  'business-support': [
    { title: 'Organise the monthly accounts for', description: 'Our receipts and expense records are in separate files. Match the entries, flag missing receipts and leave us a reusable monthly spreadsheet.', skills: ['bookkeeping', 'excel'] },
    { title: 'Help answer visitor questions at', description: 'We need someone to sort our shared inbox, draft replies to common questions and pass booking changes on to the right person.', skills: ['virtual-assistance', 'customer-support'] },
  ],
  education: [
    { title: 'Plan a school visit to', description: 'A class of ten-year-olds is visiting us. Design a one-hour activity with a printable worksheet and a short guide for the teacher.', skills: ['lesson-planning', 'curriculum-design'] },
    { title: 'Create a volunteer training course for', description: 'Turn our handbook into three short lessons. Include practice scenarios and a quiz that helps new volunteers feel ready for their first day.', skills: ['instructional-design', 'course-writing'] },
  ],
  'web-development': [
    { title: 'Build a booking page for', description: 'Visitors need to see available slots and book from their phones. Our designer has the layouts ready and our team can share the booking API.', skills: ['react', 'typescript'] },
    { title: 'Refresh the website for', description: 'Our opening times are buried three clicks deep. Bring them to the homepage and make the directions and contact form easy to use on a phone.', skills: ['nextjs', 'tailwind-css'] },
  ],
  'mobile-development': [
    { title: 'Add a mobile check-in screen for', description: 'Our team checks names on paper at the door. We need a searchable guest list that works even when the Wi-Fi drops.', skills: ['react-native', 'typescript'] },
    { title: 'Simplify mobile sign-up for', description: 'Visitors get stuck on the last step of our Flutter app. Shorten the form and make it clear when a booking goes through.', skills: ['flutter', 'ui-ux'] },
  ],
  'backend-api': [
    { title: 'Connect the booking calendar at', description: 'Our website and front desk sometimes book the same slot. Build one API for both calendars and include tests for simultaneous reservations.', skills: ['nodejs', 'rest-api', 'postgresql'] },
    { title: 'Automate booking reminders for', description: 'Send guests a reminder the day before a visit. Our Python app needs to skip cancellations and avoid sending the same message twice.', skills: ['python', 'django'] },
  ],
  'ui-ux-design': [
    { title: 'Redesign the visitor guide for', description: 'People often get lost between the entrance and the main room. Mock up a mobile map and a simple guide to the building in Figma.', skills: ['figma', 'ui-ux'] },
    { title: 'Test a new booking experience for', description: 'Interview five regular visitors about the current booking form. Use what you learn to create a clickable prototype for a shorter process.', skills: ['user-research', 'prototyping'] },
  ],
  'devops-cloud': [
    { title: 'Make site updates easier for', description: 'Our team deploys by hand. Package the app in Docker and document how to release a change on AWS and roll it back.', skills: ['docker', 'aws'] },
  ],
  'data-ml': [
    { title: 'Find the busiest hours at', description: 'We have a year of visitor counts. Chart the busiest hours by weekday so we can plan shifts and cover the afternoon rush.', skills: ['excel', 'data-analysis'] },
  ],
  'qa-testing': [
    { title: 'Test online reservations for', description: 'Some visitors get two confirmations after refreshing the page. Reproduce the issue and add a browser test that covers the whole reservation.', skills: ['playwright', 'typescript'] },
  ],
};

const names = ['Mango Tree', 'Blue Hill', 'Jasmine', 'Banyan', 'Little Lantern', 'Paper Boat',
  'Green Door', 'Wildflower', 'Copper Leaf', 'Marigold', 'Riverbend', 'Moonlight', 'Salt Air',
  'Seven Hills', 'Sunbird', 'Red Brick', 'Morning Star', 'Indigo', 'Gulmohar', 'Silver Oak'];
const places = ['Bookshop', 'Pottery Studio', 'Community Kitchen', 'Music School', 'Art Gallery',
  'Theatre', 'Craft Centre', 'Library', 'Photo Studio', 'Garden', 'Museum', 'Dance Studio'];
const cities = ['Kochi', 'Pune', 'Chennai', 'Jaipur', 'Mysuru', 'Mumbai', 'Coimbatore', 'Hyderabad'];

export function demoBrief(category: AllowedCategory, index: number) {
  const choices = briefs[category];
  const brief = choices[index % choices.length]!;
  let n = Math.floor(index / choices.length);
  const name = names[n % names.length];
  n = Math.floor(n / names.length);
  const place = places[n % places.length];
  const city = cities[Math.floor(n / places.length) % cities.length];
  return {
    title: `${brief.title} ${name} ${place}${brief.suffix ?? ''} in ${city}`,
    description: brief.description,
    requiredSkills: brief.skills,
  };
}

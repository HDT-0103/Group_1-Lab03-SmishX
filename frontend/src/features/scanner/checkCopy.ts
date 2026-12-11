// Plain-language wording for the /check page. No engine jargon here; the technical
// view (/scanner) keeps its own copy. Advice is written by the web per verdict, so it is always short and starts
// with a verb. The model's own advice stays in the technical view.
export const checkCopy = {
  title: 'Is this message a scam?',
  subtitle: 'Paste the message here. We will check it.',
  label: 'Your message',
  placeholder: 'Paste or type the message here',
  privacy: 'Your message is sent to an online service to be checked. Do not include passwords or codes.',
  freeTier: (name: string) => `This service uses a free ${name} AI tier. ${name} may use what you send to improve its products.`,
  inputsUsed: (name: string) => `${name} may use what you send.`,
  recordedOnly: 'Only saved examples can be shown right now.',
  check: 'Check this message',
  again: 'Check another message',
  stop: 'Stop checking',
  retry: 'Try again',
  validation: {
    blank: 'Please paste or type a message first.',
    tooLong: 'This message is too long. Please shorten it.',
    unreadable: 'This message has characters we cannot read. Please paste it again.',
  },
  service: {
    checking: 'Getting ready. Please wait a moment.',
    disconnected: 'We cannot reach the checking service. Check your internet, then press “Try again”.',
    notReady: 'The checking service is not available right now. Please try again later.',
  },
  progress: {
    title: 'Checking your message',
    queued: 'Other messages are being checked first. Please wait.',
    note: 'This can take a few minutes. Please keep this page open.',
    slow: 'This is taking longer than usual. You can keep waiting or stop.',
    state: { done: 'Done', current: 'Checking now', waiting: 'Waiting', problem: 'Could not check', unchecked: 'Not checked' },
  },
  verdict: {
    danger: 'This may be a scam message',
    safe: 'We found no clear signs of a scam',
    unsure: 'We are not sure. Please be careful',
    failed: 'We could not check this message',
    stopped: 'You stopped the check',
  },
  why: 'Why:',
  reason: {
    brand: (brand: string) => `This message may be pretending to be from ${brand}.`,
    link: 'This message asks you to open a link.',
    danger: 'The check found warning signs in this message.',
    safe: 'The check did not find warning signs. A new kind of scam can still be missed.',
    unsure: 'The check could not give a clear answer.',
  },
  partial: 'Some checks did not finish.',
  failed: {
    network: 'The connection was lost. Please try again.',
    busy: 'The service is busy or has reached its limit. Please try again later.',
    long: 'This message could not be sent. Please shorten it and try again.',
    other: 'Something went wrong on our side. Please try again later.',
  },
  stopped: 'Press “Check this message” to start again.',
  adviceTitle: 'What to do',
  advice: {
    danger: [
      'Do not click any link in the message.',
      'Do not tell anyone your passwords or one-time codes.',
      'Call your bank or the company using a number you trust, such as the one on your card.',
    ],
    safe: [
      'Check who sent it before you reply or pay.',
      'Do not tell anyone your passwords or one-time codes.',
      'Call the company using a number you trust if anything seems odd.',
    ],
    unsure: [
      'Wait before you click any link or send money.',
      'Do not tell anyone your passwords or one-time codes.',
      'Ask a family member, or call the company using a number you trust.',
    ],
  },
  source: { live: 'Result from the analysis service', recorded: 'Saved example, not a new check' },
  technical: 'Technical details (for researchers)',
  pageTitle: 'Check a message | ViGuard',
}

// Four plain steps over the backend's step names, in the order the pipeline runs them.
export const stepGroups = [
  { id: 'read', label: 'Reading your message', steps: ['extract_urls_brands'] },
  { id: 'link', label: 'Checking the link', steps: ['redirect_chain'] },
  { id: 'site', label: 'Seeing whether the website can be trusted', steps: ['page_text', 'page_summary', 'domain_info', 'screenshot_capture', 'screenshot_description', 'brand_search'] },
  { id: 'write', label: 'Writing the explanation', steps: ['final_decision', 'user_explanation'] },
]

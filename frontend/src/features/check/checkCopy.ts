// Plain English wording for /check. No technical terms here; they live under "Technical details".
// Advice on the main screen is written by the web and depends only on the verdict. Anything the model wrote
// stays in the technical block, as received.
export const checkCopy = {
  pageTitle: 'Check a message | ViGuard',
  title: 'Is this message a scam?',
  intro: 'Paste the message you received into the box below.',
  label: 'Your message',
  check: 'Check this message',
  again: 'Check another message',
  stop: 'Stop checking',
  retry: 'Try again',
  privacy: 'Your message is sent to an online service to be checked. Do not paste passwords or codes.',
  freeTier: (name: string) => `This service uses a free plan from ${name}. ${name} may use what you send to improve its products.`,
  inputsUsed: (name: string) => `${name} may use what you send.`,
  recordedOnly: 'Only saved example messages can be shown right now.',
  validation: {
    blank: 'Please paste or type a message first.',
    tooLong: 'This message is too long. Please make it shorter.',
    unreadable: 'We cannot read some letters in this message. Please paste it again.',
  },
  service: {
    checking: 'Getting ready. Please wait.',
    disconnected: 'We cannot reach the checking service. Check your internet, then press “Try again”.',
    notReady: 'The checking service is off right now. Please try again later.',
  },
  progress: {
    title: 'Checking your message',
    queued: 'Other messages are being checked first. Please wait.',
    wait: 'This can take a few minutes.',
    slow: 'This is taking longer than usual. You can keep waiting or press “Stop checking”.',
    state: { done: 'Done', current: 'Checking now', waiting: 'Waiting', problem: 'Could not check', unchecked: 'Not checked' },
  },
  verdict: {
    danger: 'This message looks like a scam',
    safe: 'We found no signs of a scam',
    unsure: 'We are not sure. Be careful',
  },
  partial: 'Some checks did not finish.',
  recorded: 'This is a saved result, not a new check.',
  adviceTitle: 'What you should do',
  adviceSource: 'General advice from this site',
  advice: {
    danger: [
      'Do not tap any link in the message.',
      'Do not give your passwords or codes to anyone.',
      'Call your bank or the company on a number you trust.',
    ],
    safe: [
      'Check who sent it before you reply or pay.',
      'Do not give your passwords or codes to anyone.',
      'Call the company if anything seems strange.',
    ],
    unsure: [
      'Wait before you tap a link or send money.',
      'Do not give your passwords or codes to anyone.',
      'Ask a family member, or call the company on a number you trust.',
    ],
  },
  failedTitle: 'We could not check this message',
  stoppedTitle: 'You stopped the check',
  failed: {
    network: 'The connection was lost. Check your internet, then try again.',
    busy: 'The service is busy or has reached its limit. Please try again later.',
    long: 'This message could not be sent. Please make it shorter and try again.',
    notReady: 'The checking service is off right now. Please try again later.',
    other: 'Something went wrong on our side. Please try again later.',
    stopped: 'There is no result. Press “Try again” to check it.',
  },
  technical: {
    title: 'Technical details',
    byModel: 'The advice and explanation below were written by the model.',
    raw: 'Full response (JSON)',
    scanner: 'Open the full scanner',
  },
}

// Four plain steps over the backend's step names, in the order the pipeline runs them.
export const stepGroups = [
  { id: 'read', label: 'Reading your message', steps: ['extract_urls_brands'] },
  { id: 'link', label: 'Checking the link', steps: ['redirect_chain'] },
  { id: 'site', label: 'Checking if the website can be trusted', steps: ['page_text', 'page_summary', 'domain_info', 'screenshot_capture', 'screenshot_description', 'brand_search'] },
  { id: 'write', label: 'Deciding the result', steps: ['final_decision', 'user_explanation'] },
]

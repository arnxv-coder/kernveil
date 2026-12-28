// Original kernscan guides. Each article answers real questions founders and
// developers ask about website security, written to be read on its own (every
// section opens with a direct answer) so search engines and AI assistants can
// quote a passage without losing the thread.

export const GUIDES_UPDATED = "2026-12-28";

export const GUIDES = [
  {
    slug: "security-headers-explained",
    title: "Security headers explained in plain English",
    seoTitle: "Security Headers Explained in Plain English (With Examples) - kernscan",
    description:
      "What CSP, HSTS, X-Frame-Options, X-Content-Type-Options and Referrer-Policy actually do, how to check your site for them, and the exact header values to use.",
    date: "2026-12-28",
    readMins: 6,
    lede: "Security headers are small instructions your web server sends with every page. They tell the browser to block whole classes of attacks before any code can run. Here is what each one does and what to set.",
    sections: [
      {
        id: "what-are-security-headers",
        h: "What are security headers?",
        paras: [
          "Security headers are HTTP response headers that tell a browser how to behave safely on your site. They do not fix bugs in your code, but they reduce the damage a bug can do: they can stop injected scripts from running, stop your pages from being framed by a phishing site, and force the connection to stay encrypted.",
          "You can see yours by opening your browser's developer tools, choosing the Network tab, reloading your homepage and clicking the document request. Whatever your host or framework sends is listed under Response Headers.",
        ],
      },
      {
        id: "which-headers-matter",
        h: "Which security headers matter most?",
        paras: [
          "Five headers cover the attacks seen most often on small business and startup sites. Every other header is optional; these are the ones kernscan's free scan checks and scores.",
        ],
        list: [
          "Content-Security-Policy (CSP) tells the browser which sources of scripts, styles, images and frames are allowed. A strict policy turns a script-injection bug into a blocked request instead of stolen sessions.",
          "Strict-Transport-Security (HSTS) tells the browser to use HTTPS for your domain for a set time, so a downgrade to plain HTTP cannot be triggered. Start with max-age=86400 and raise it to 31536000 once HTTPS works everywhere.",
          "X-Frame-Options: DENY (or a CSP frame-ancestors 'none' rule) stops other sites from loading your pages inside a frame, which blocks clickjacking.",
          "X-Content-Type-Options: nosniff stops browsers from guessing a file's type, so an uploaded text file cannot be treated as a script.",
          "Referrer-Policy: strict-origin-when-cross-origin limits how much of your URL is shared with other sites.",
        ],
      },
      {
        id: "safe-defaults",
        h: "What are safe default header values?",
        paras: [
          "A practical baseline that rarely breaks a typical marketing site or web app looks like this. Test it on a staging copy first, because a CSP that is too tight blocks legitimate scripts and analytics.",
        ],
        code: {
          label: "HTTP response headers",
          text: [
            "Strict-Transport-Security: max-age=31536000; includeSubDomains",
            "X-Content-Type-Options: nosniff",
            "X-Frame-Options: DENY",
            "Referrer-Policy: strict-origin-when-cross-origin",
            "Content-Security-Policy: default-src 'self'; script-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
          ].join("\n"),
        },
        note: "If your site embeds third-party scripts such as payments or analytics, add only those origins to script-src instead of weakening the whole policy.",
      },
      {
        id: "check-your-headers",
        h: "How do I check my own site's security headers?",
        paras: [
          "Run a free kernscan scan on your domain. The security headers check reads the response your site actually sends, marks each header as present, missing or partial, and gives you the next step. No signup is needed for the 11 standard checks.",
        ],
      },
    ],
    faqs: [
      {
        q: "Do security headers make a website unhackable?",
        a: "No. They reduce the impact of common attacks such as script injection, clickjacking and protocol downgrade. You still need patched software, strong authentication and no leaked secrets.",
      },
      {
        q: "Will adding security headers break my site?",
        a: "A strict Content-Security-Policy can block scripts, fonts or analytics you did not list. Add the other four headers first, then roll out CSP in report-only mode before enforcing it.",
      },
      {
        q: "Where do I set security headers?",
        a: "Usually in your host or CDN configuration: vercel.json headers, netlify.toml, Cloudflare rules, an Nginx add_header block, or middleware such as Helmet for Express. Your framework documentation lists the exact syntax.",
      },
    ],
    cta: "Check your live headers in about 10 seconds",
  },
  {
    slug: "email-authentication-spf-dkim-dmarc",
    title: "SPF, DKIM and DMARC without the jargon",
    seoTitle: "SPF, DKIM and DMARC Explained Simply (And How to Check Them) - kernscan",
    description:
      "How email authentication works: what SPF, DKIM and DMARC records do, why missing DMARC lets anyone spoof your domain, and how to check each record in minutes.",
    date: "2026-12-28",
    readMins: 7,
    lede: "SPF, DKIM and DMARC are DNS records that tell receiving mail servers which senders are allowed to use your domain. Without them, anyone can send invoices or password resets that look like they came from you.",
    sections: [
      {
        id: "why-email-auth-matters",
        h: "Why does email authentication matter for a small business?",
        paras: [
          "Email authentication stops attackers from spoofing your domain. If your domain does not publish these records, a fraudster can email your customers from a look-alike server and ask for a payment or a login code. Those messages pass most spam filters because your domain has not told the world who is allowed to send for it.",
          "If you use a tool like Stripe, Razorpay, Zoho or Google Workspace, deliverability also suffers when records are missing: legitimate invoices and password resets start landing in spam.",
        ],
      },
      {
        id: "spf",
        h: "What does an SPF record do?",
        paras: [
          "SPF (Sender Policy Framework) is a TXT record that lists the servers allowed to send mail for your domain. It starts with v=spf1 and ends with an enforcement rule such as -all. For example, if you only send through Google Workspace and your own marketing tool, the record has two include terms and a hard fail.",
        ],
        code: {
          label: "TXT record on your domain",
          text: "v=spf1 include:_spf.google.com include:spf.your-tool.com -all",
        },
        note: "Keep every domain to one SPF record with at most ten DNS lookups. Merge old records instead of adding a second v=spf1 record, because multiple SPF records fail.",
      },
      {
        id: "dkim",
        h: "What is DKIM and why does it need a selector?",
        paras: [
          "DKIM (DomainKeys Identified Mail) adds a digital signature to every outgoing message. The private key stays with your mail provider; the public key is published under a selector hostname such as selector1._domainkey.yourdomain.com. A valid signature shows the message was not altered in transit.",
          "Selectors differ by provider. Google uses google._domainkey, Microsoft 365 uses selector1 and selector2, and most newsletter tools use their own. Copy the exact DNS records from your provider's setup page.",
        ],
      },
      {
        id: "dmarc",
        h: "What does DMARC actually enforce?",
        paras: [
          "DMARC tells receiving servers what to do when a message fails SPF and DKIM. It also sends you reports about who is sending mail as your domain. Start with a monitoring policy, then move to quarantine, then reject.",
        ],
        code: {
          label: "TXT record on _dmarc.yourdomain.com",
          text: "v=DMARC1; p=none; rua=mailto:dmarc@yourdomain.com; pct=100",
        },
        note: "After two to four weeks of clean reports, change p=none to p=quarantine, then to p=reject. A domain with no DMARC record leaves every spoofed message to the receiver's guesswork.",
      },
      {
        id: "check-email-records",
        h: "How can I check SPF, DKIM and DMARC on my domain?",
        paras: [
          "Run a free kernscan scan. It resolves your live DNS records, reports SPF, DKIM, DMARC, MX, DNSSEC and CAA separately, and tells you the exact record to change when something is missing.",
        ],
      },
    ],
    faqs: [
      {
        q: "Is SPF enough on its own?",
        a: "No. SPF only checks the envelope sender and breaks when messages are forwarded. Pair it with DKIM and a DMARC policy that tells receivers what to do when both fail.",
      },
      {
        q: "Why does my DMARC record say p=none?",
        a: "p=none is a monitoring policy. Mail servers accept or reject the message on their own and send reports to your rua address. It is a starting point, not protection; move to p=reject once reports look clean.",
      },
      {
        q: "Why does kernscan show DKIM as a warning or unknown?",
        a: "DKIM depends on a selector that only your mail provider knows, so a scanner may not find the key under common selectors. Publish your provider's DKIM record, then confirm it with a test email.",
      },
    ],
    cta: "Check your SPF, DKIM and DMARC records now",
  },
  {
    slug: "exposed-files-env-git-backups",
    title: "How websites leak .env, .git and backup files",
    seoTitle: "Exposed .env, .git and Backup Files: How to Find and Fix Them - kernscan",
    description:
      "Why misconfigured servers expose secrets like .env, .git/config and database dumps, how to test your own site safely, and the exact rules to block them.",
    date: "2026-12-28",
    readMins: 6,
    lede: "An exposed file is a private file your web server happily hands to anyone who guesses its name. The three most costly leaks are .env files, .git folders and database backups. All are easy to test and easy to fix.",
    sections: [
      {
        id: "how-leaks-happen",
        h: "How do .env and .git files end up public?",
        paras: [
          "Most leaks happen when a project directory is served directly instead of a build folder. During development the .env file and .git folder sit next to your code; if you point Apache, Nginx or a misconfigured static host at that folder, every file under it is downloadable. Deploying the right folder, usually dist or build, removes the problem.",
          "A second common cause is a catch-all rewrite. A single-page app that returns index.html for every path is safe for .env (the server returns the app shell, not the file), but the same rewrite can mask a real leak during testing. Always check the response body and content type, not just the status code.",
        ],
      },
      {
        id: "what-attackers-try",
        h: "Which files do attackers look for first?",
        paras: [
          "Automated scanners try a short list of well-known paths within minutes of a site going online. If any of them returns real content, credentials are usually in it.",
        ],
        list: [
          "/.env, /.env.local, /.env.production - database URLs, API keys, payment secrets",
          "/.git/config and /.git/HEAD - Git metadata that can let someone download your source code",
          "/backup.zip, /database.sql, /dump.sql - full copies of your data",
          "/.aws/credentials, /.ssh/id_rsa - cloud keys and server keys, if a home directory is served",
          "/phpinfo.php, /server-status - server configuration details",
        ],
      },
      {
        id: "test-safely",
        h: "How can I check my site without exposing secrets?",
        paras: [
          "Open each path in a private browser window and look at what comes back. A 404, or your app's normal index page, means the file is not being served. If you see KEY=value lines, a Git config or a SQL dump, treat every credential in that file as compromised.",
          "kernscan's exposure check requests these paths from outside, like an attacker would, and reports only whether a file is reachable. Public scans never store or display the contents.",
        ],
      },
      {
        id: "fix-the-leak",
        h: "What do I do after finding an exposed file?",
        paras: [
          "Remove the public access, rotate every secret that lived in the file, and redeploy. Deleting the file alone is not enough, because anyone who downloaded it before the fix still has the old keys.",
        ],
        list: [
          "Deploy only the build output folder, never the repository root.",
          "Block dot-files and backups at the server: for Nginx, add `location ~ /\\. { deny all; }` and a rule for .sql, .zip and .bak files.",
          "Rotate the database password, API keys and payment keys that appeared in the file.",
          "Add .env, .env.* and backups to .gitignore, and check your build config so they are not copied into public/.",
          "Re-run the scan to confirm the path now returns 404 or the app shell.",
        ],
      },
    ],
    faqs: [
      {
        q: "Is it safe to scan my own website for exposed files?",
        a: "Yes, when you own or manage the domain. kernscan only sends ordinary GET and HEAD requests to a short list of known paths and refuses private or internal addresses. It does not exploit anything.",
      },
      {
        q: "If the server returns my app's index page for /.env, is that safe?",
        a: "Yes. A catch-all rewrite that returns the single-page app shell means the real file is not reachable. What matters is whether the response contains the file's actual contents.",
      },
      {
        q: "I deleted the .env file from the server. Am I safe?",
        a: "Only if you rotated the secrets first. Public exposure can happen in minutes, so assume anything inside the file was copied and replace those credentials.",
      },
    ],
    cta: "Test your site for exposed files now",
  },
  {
    slug: "how-to-read-a-security-scan-report",
    title: "How to read a security scan report and know what to fix first",
    seoTitle: "How to Read a Security Scan Report (and Fix Issues in Order) - kernscan",
    description:
      "What a security score and grade mean, how to tell a critical finding from a minor warning, and the order that fixes reduce risk fastest.",
    date: "2026-12-28",
    readMins: 5,
    lede: "A security scan report is a prioritized to-do list, not a grade for your whole company. Here is how to read the score, what the statuses mean, and which fix to make first.",
    sections: [
      {
        id: "score-and-grade",
        h: "What does the score and letter grade mean?",
        paras: [
          "kernscan starts every domain at 100 and subtracts points for each failed check, weighted by how much that rule matters. Passes cost nothing, warnings cost a little, and unknown checks never lower the score. The grade turns the number into a quick label: A is 90 and above, B is 75, C is 60, D is 40, and anything lower is F.",
          "A B grade is normal for a site that is basically fine but missing a couple of headers. An A means every weighted check passed. A low score is not a verdict on your code; it points at specific configuration changes.",
        ],
      },
      {
        id: "statuses",
        h: "What do pass, warn, fail and unknown mean?",
        paras: [
          "Each finding carries a status so you can tell action needed from information only.",
        ],
        list: [
          "Pass - the check found the protection it looks for. Nothing to do.",
          "Warn - something is present but weak, partial or inconsistent, such as an SPF record without an enforcement rule.",
          "Fail - the protection is missing or actively broken, such as an open .env file or plain HTTP with no redirect to HTTPS.",
          "Unknown - the scanner could not see a definitive answer, often because a DNS record needs a selector or a request timed out. It does not hurt your score.",
        ],
      },
      {
        id: "fix-in-order",
        h: "Which findings should I fix first?",
        paras: [
          "Fix in order of how directly an issue can be abused. Exposed secrets and plain-HTTP pages come first, because they give an attacker something immediately usable. Missing headers and DNS hardening come next.",
        ],
        list: [
          "1. Reachable files that hold secrets (.env, backups, database dumps). Remove from the web root and rotate the secrets.",
          "2. HTTPS not enforced. Redirect HTTP to HTTPS and add HSTS once every page loads over HTTPS.",
          "3. Missing security headers. Add the five baseline headers, starting with nosniff, frame denial and a referrer policy.",
          "4. Email authentication. Publish SPF, DKIM and a DMARC record so nobody can spoof your domain.",
          "5. DNS hardening. Add CAA so only your certificate authority of choice can issue certificates for the domain.",
        ],
      },
      {
        id: "after-fixing",
        h: "How do I confirm a fix actually worked?",
        paras: [
          "Make the change, wait for DNS to update if you edited records (usually minutes, sometimes a few hours), then re-scan. A check only turns green when the live response changes. For headers, the scan reads your real homepage response; for email records, it resolves DNS directly from public resolvers.",
        ],
      },
    ],
    faqs: [
      {
        q: "Is a free website security scan accurate?",
        a: "It is accurate about what it can observe from outside: HTTPS, TLS, headers, DNS and exposure checks are read live from your domain. It cannot see your source code, server internals or authenticated areas, so use a codebase scan for those.",
      },
      {
        q: "Why did my score change between scans?",
        a: "DNS and HTTP results depend on what your servers return at that moment. A recent deploy, a new proxy or DNS propagation can change results. Re-scan after changes settle.",
      },
      {
        q: "What is the difference between a standard, Premium and Deep scan?",
        a: "Standard runs 11 core checks free with no signup. Premium adds CORS, cookie and CSP review plus five more exposure paths. Deep adds HTTP-method, redirect-chain and scoped subdomain checks with 13 more exposure paths. Advanced scans use your plan's weekly allowance.",
      },
    ],
    cta: "Scan your website and get your first fix",
  },
];

export function getGuide(slug) {
  return GUIDES.find((g) => g.slug === slug) || null;
}

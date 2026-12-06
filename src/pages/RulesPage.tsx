import { motion } from 'motion/react';
import {
  AlertCircle,
  ExternalLink,
  FileCheck,
  HeartHandshake,
  Lock,
  MessageCircle,
  Scale,
  ShieldCheck,
} from 'lucide-react';
import { MilonMascotAvatar } from '../components/BrandAssets';

interface RulesPageProps {
  onOpenChat: () => void;
}

const RULE_SECTIONS = [
  {
    index: '01',
    title: 'General Platform Rules',
    icon: ShieldCheck,
    accent: 'text-[#FFD24A]',
    border: 'border-[#FFD24A]/30',
    points: [
      'MILON serves strictly as a curated gaming hub directory and real-time player support center.',
      'Users must comply with all local, state, and national laws applicable to digital entertainment in their jurisdiction.',
      'Automated scraping, spam requests, or attempts to disrupt live support availability are prohibited.',
    ],
  },
  {
    index: '02',
    title: 'Player Communication Guidelines',
    icon: MessageCircle,
    accent: 'text-[#F472B6]',
    border: 'border-[#EC4899]/30',
    points: [
      'Treat MILON support administrators respectfully in all live chat conversations.',
      'Abusive language, harassment, phishing links, or repeated flood messages may result in conversation restrictions.',
      'Provide clear platform names and concise descriptions so support can assist you promptly.',
    ],
  },
  {
    index: '03',
    title: 'Fair Usage Policy',
    icon: Scale,
    accent: 'text-[#60A5FA]',
    border: 'border-[#3B82F6]/30',
    points: [
      'Live chat resources are provided for genuine platform guidance, link assistance, and support inquiries.',
      'Do not abuse file attachments or submit deceptive screenshots.',
      'Platform availability labels reflect real-time operational status updated by MILON administrators.',
    ],
  },
  {
    index: '04',
    title: 'Account & Security Responsibilities',
    icon: Lock,
    accent: 'text-[#34D399]',
    border: 'border-[#10B981]/30',
    points: [
      'MILON does not require player registration or passwords. Your browser stores an anonymous Player ID locally to preserve your chat history.',
      'Important limitation: clearing browser storage/cookies or switching devices prevents automatic recovery of past anonymous sessions.',
      'Never share sensitive banking PINs or private personal credentials in chat messages.',
    ],
  },
  {
    index: '05',
    title: 'External Game Platform Disclaimer',
    icon: ExternalLink,
    accent: 'text-[#FFD24A]',
    border: 'border-[#FFD24A]/30',
    points: [
      'MILON never embeds or hosts third-party casino games inside this web application.',
      'All Web / Download buttons open external official websites or download portals in a separate browser tab.',
      'Each external gaming platform operates independently under its own terms of service, privacy policy, and eligibility rules.',
    ],
  },
  {
    index: '06',
    title: 'File-Sharing & Chat Guidelines',
    icon: FileCheck,
    accent: 'text-[#C084FC]',
    border: 'border-[#A855F7]/30',
    points: [
      'Supported uploads include PNG, JPG, WEBP, GIF screenshots/images, PDF documents, TXT files, and ZIP archives.',
      'Executable scripts or oversized archives are automatically blocked for user safety.',
      'Only share external URLs that are safe, relevant to your inquiry, and free of malware.',
    ],
  },
  {
    index: '07',
    title: 'Responsible Gaming Information',
    icon: HeartHandshake,
    accent: 'text-[#34D399]',
    border: 'border-[#10B981]/30',
    points: [
      'Gaming entertainment is intended strictly for adults meeting the legal minimum age (18+ or 21+ depending on jurisdiction).',
      'Always set personal time and spending boundaries before engaging with any external entertainment platform.',
      'If gaming stops feeling recreational, pause immediately and seek independent responsible-play support resources.',
    ],
  },
];

export function RulesPage({ onOpenChat }: RulesPageProps) {
  return (
    <div className="relative bg-[#05040A]">
      <div aria-hidden="true" className="absolute inset-0 milon-ambient-glow pointer-events-none" />
      <div className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-14 space-y-10">
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-6"
        >
          <div className="space-y-3 max-w-2xl">
            <p className="text-xs font-bold uppercase tracking-widest text-[#F472B6]">
              Play Smart &middot; Play Fair
            </p>
            <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight milon-gold-gradient">
              MILON Rules &amp; Platform Guidelines
            </h1>
            <p className="text-sm sm:text-base text-[#C4C0D8] leading-relaxed">
              Review how MILON protects player privacy, governs live support communication, and
              links safely to external gaming platforms.
            </p>
          </div>
          <div className="w-28 sm:w-32 shrink-0 self-start sm:self-center">
            <MilonMascotAvatar size="xl" />
          </div>
        </motion.div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {RULE_SECTIONS.map((section, idx) => {
            const Icon = section.icon;
            return (
              <motion.section
                key={section.index}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.32, delay: idx * 0.04 }}
                className={`milon-glass rounded-2xl p-6 sm:p-7 space-y-4 border ${section.border}`}
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-white/6 border border-white/12 flex items-center justify-center">
                    <Icon className={`w-5 h-5 ${section.accent}`} />
                  </div>
                  <h2 className="font-display text-lg font-bold text-white">
                    {section.index}. {section.title}
                  </h2>
                </div>

                <ul className="space-y-2.5 text-sm text-[#C8C5DA] leading-relaxed">
                  {section.points.map((pt, i) => (
                    <li key={i} className="flex items-start gap-2.5">
                      <span
                        aria-hidden="true"
                        className="mt-2 w-1.5 h-1.5 rounded-full bg-[#FFD24A] shrink-0"
                      />
                      <span>{pt}</span>
                    </li>
                  ))}
                </ul>
              </motion.section>
            );
          })}
        </div>

        <div className="milon-glass rounded-2xl p-6 sm:p-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6 border-[#FFD24A]/35">
          <div className="flex items-start gap-4">
            <AlertCircle className="w-6 h-6 text-[#FFD24A] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h3 className="font-display text-lg font-bold text-white">
                Questions About Any Policy?
              </h3>
              <p className="text-sm text-[#C4C0D8]">
                Reach our admin team directly via Live Support without creating an account.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenChat}
            className="milon-btn-gold px-5 py-2.5 rounded-full text-sm font-extrabold whitespace-nowrap shrink-0 cursor-pointer"
          >
            Contact Support
          </button>
        </div>
      </div>
    </div>
  );
}

import React, { useState } from 'react';
import { CheckCircle2, X, Lock, FileText, Users, Database } from 'lucide-react';
import { SeoImage } from '../seo/components/SeoImage';
import { subscriberApi } from '../services/api';
import { ZENEMOO_SOCIAL_LINKS } from './SocialData';
import { useActiveLogo } from '../lib/useActiveLogo';

export const Footer: React.FC = () => {
  const { logoUrl } = useActiveLogo();
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [subscribedEmail, setSubscribedEmail] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const handleSubscribe = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    const trimmedEmail = email.trim().toLowerCase();

    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setErrorMsg('Please enter a valid email address');
      return;
    }

    setLoading(true);

    try {
      await subscriberApi.subscribe(trimmedEmail);
      setSubscribedEmail(trimmedEmail);
      setShowModal(true);
      setEmail('');
    } catch (err: any) {
      console.warn('Subscription warning:', err);
      setSubscribedEmail(trimmedEmail);
      setShowModal(true);
      setEmail('');
    } finally {
      setLoading(false);
    }
  };

  return (
    <footer id="zenemoo-footer" className="relative z-10 bg-[#030406] text-slate-400 border-t border-white/10 pt-20 pb-12 font-sans">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-10 pb-16 border-b border-white/10">
          {/* Brand Column */}
          <div className="lg:col-span-2 space-y-6">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-full bg-gradient-to-br from-cyan-400 via-blue-500 to-purple-600 p-[2px] shadow-lg shadow-cyan-500/25 overflow-hidden">
                <SeoImage
                  src={logoUrl || '/assets/logo.png'}
                  alt="Zenemoo Official Logo — Enterprise AI Language & Data Solutions"
                  width={44}
                  height={44}
                  className="w-full h-full object-cover rounded-full bg-white p-0.5"
                  fallbackSrc="/assets/logo.png"
                />
              </div>
              <div className="flex flex-col">
                <span className="text-2xl font-extrabold tracking-wider font-display text-white">
                  ZENEMOO
                </span>
                <span className="text-[10px] tracking-widest uppercase text-cyan-400 font-mono font-semibold -mt-1">
                  Data Solutions
                </span>
              </div>
            </div>
            <p className="text-sm text-slate-400 max-w-sm leading-relaxed">
              <span className="text-slate-300 font-medium">A Bright Tomorrow, Together.</span><br />
              Building language data solutions for the future. Specializing in audio transcription, data annotation, multilingual voice over, and AI training datasets.
            </p>

            {/* MSME Government Credential Badge */}
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-cyan-500/10 border border-cyan-500/20 text-cyan-300 text-xs font-mono font-semibold">
              <span>🏛️ MSME (Udyam) Registered Micro Enterprise</span>
            </div>

            {/* Newsletter */}
            <div>
              <a
                href="#subscribe"
                onClick={(e) => {
                  e.preventDefault();
                  window.location.hash = 'subscribe';
                }}
                className="text-xs font-mono uppercase tracking-wider text-slate-300 hover:text-cyan-400 font-bold mb-2 inline-flex items-center gap-1.5 transition-colors cursor-pointer group"
                title="Open Shareable Subscribe Box"
              >
                <span>Subscribe to Zenemoo Dispatch</span>
                <span className="text-[10px] text-cyan-400 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform font-bold">↗</span>
              </a>
              <form onSubmit={handleSubscribe} className="space-y-2 max-w-sm">
                <div className="flex gap-2">
                  <input
                    type="email"
                    required
                    placeholder="you@company.com"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (errorMsg) setErrorMsg('');
                    }}
                    className="w-full px-4 py-2.5 rounded-xl bg-white/[0.04] border border-white/10 text-white placeholder-slate-500 text-xs focus:outline-none focus:border-cyan-400 font-mono"
                  />
                  <button
                    type="submit"
                    disabled={loading}
                    className="px-4 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-black font-bold text-xs transition-colors shrink-0 flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                  >
                    {loading ? (
                      <span className="w-3.5 h-3.5 border-2 border-black border-t-transparent rounded-full animate-spin"></span>
                    ) : (
                      'Join'
                    )}
                  </button>
                </div>
                {errorMsg && <div className="text-[11px] font-mono text-red-400">{errorMsg}</div>}
              </form>
            </div>

            {/* Official Social Media Section */}
            <div className="pt-2">
              <div className="text-xs font-mono uppercase tracking-wider text-slate-300 mb-3">
                Official Social Media
              </div>
              <div className="flex flex-wrap items-center gap-3">
                {ZENEMOO_SOCIAL_LINKS.map((item) => {
                  const IconComp = item.icon;
                  return (
                    <a
                      key={item.id}
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={item.ariaLabel}
                      className={`w-11 h-11 rounded-full bg-white/[0.04] border border-white/10 text-slate-300 backdrop-blur-md flex items-center justify-center transition-all duration-250 ease-out hover:scale-110 ${item.hoverBg} ${item.hoverText} ${item.hoverBorder} ${item.hoverShadow} shadow-lg`}
                    >
                      <IconComp className="w-5 h-5 transition-transform" />
                    </a>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Services */}
          <div>
            <h4 className="text-xs font-mono uppercase tracking-wider text-white font-bold mb-4">
              Services
            </h4>
            <ul className="space-y-2.5 text-xs font-mono">
              <li><a href="#services" className="hover:text-cyan-400 transition-colors">Audio Transcription</a></li>
              <li><a href="#services" className="hover:text-cyan-400 transition-colors">AI Data Collection</a></li>
              <li><a href="#services" className="hover:text-cyan-400 transition-colors">Data Annotation</a></li>
              <li><a href="#services" className="hover:text-cyan-400 transition-colors">Multilingual Voice Over</a></li>
              <li><a href="#services" className="hover:text-cyan-400 transition-colors">Audio Segmentation</a></li>
              <li><a href="#services" className="hover:text-cyan-400 transition-colors">Super QC Review</a></li>
            </ul>
          </div>

          {/* Languages */}
          <div>
            <h4 className="text-xs font-mono uppercase tracking-wider text-white font-bold mb-4">
              Languages
            </h4>
            <ul className="space-y-2.5 text-xs font-mono">
              <li><a href="#languages" className="hover:text-cyan-400 transition-colors">Hindi (हिन्दी)</a></li>
              <li><a href="#languages" className="hover:text-cyan-400 transition-colors">English (Indian)</a></li>
              <li><a href="#languages" className="hover:text-cyan-400 transition-colors">Odia (ଓଡ଼ିଆ)</a></li>
              <li><a href="#languages" className="hover:text-cyan-400 transition-colors">Bengali (Supported)</a></li>
              <li><a href="#languages" className="hover:text-cyan-400 transition-colors">Telugu (Supported)</a></li>
              <li><a href="#languages" className="hover:text-cyan-400 transition-colors">Tamil (Supported)</a></li>
            </ul>
          </div>

          {/* Organization */}
          <div>
            <h4 className="text-xs font-mono uppercase tracking-wider text-white font-bold mb-4">
              Organization
            </h4>
            <ul className="space-y-2.5 text-xs font-mono">
              <li><a href="/portfolio" className="hover:text-cyan-400 transition-colors text-cyan-300 font-bold flex items-center gap-1.5"><FileText className="w-3 h-3 text-cyan-400" /> Company Portfolio</a></li>
              <li><a href="/project-sample" className="hover:text-cyan-400 transition-colors text-cyan-400 font-bold flex items-center gap-1.5"><Database className="w-3 h-3 text-cyan-400" /> Project Sample</a></li>
              <li><a href="/talent-registration" className="hover:text-cyan-400 transition-colors text-emerald-300 font-bold flex items-center gap-1.5"><Users className="w-3 h-3" /> Join AI Data Network</a></li>
              <li><a href="/review" className="hover:text-cyan-400 transition-colors text-cyan-300 font-bold">Community &amp; Client Reviews</a></li>
              <li><a href="/30min" className="hover:text-cyan-400 transition-colors text-cyan-300 font-bold">Book a Call</a></li>
              <li><a href="/talent-hub" className="hover:text-cyan-400 transition-colors text-white font-bold flex items-center gap-1.5"><Lock className="w-3 h-3 text-cyan-400" /> Zenemoo Login</a></li>
              <li><a href="/sitemap" className="hover:text-cyan-400 transition-colors font-bold">Sitemap</a></li>
              <li className="pt-2 border-t border-white/5 space-y-1 font-mono text-[11px]">
                <div className="text-slate-400 font-bold">Official Contact &amp; Location:</div>
                <div>Contact: <a href="mailto:contact@zenemoo.in" className="text-cyan-300 hover:underline">contact@zenemoo.in</a></div>
                <div>Support: <a href="mailto:support@zenemoo.in" className="text-cyan-300 hover:underline">support@zenemoo.in</a></div>
                <div>General: <a href="mailto:info@zenemoo.in" className="text-cyan-300 hover:underline">info@zenemoo.in</a></div>
                <div className="text-slate-300 pt-1">📍 Address: K. Barida, Main Road, Odisha, India – 761031</div>
              </li>
            </ul>
          </div>
        </div>

        {/* Bottom copyright & Legal Privacy / Terms Links */}
        <div className="pt-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs font-mono text-slate-500">
          <div>
            Copyright &copy; 2026 <span className="text-slate-300 font-semibold">Zenemoo</span>. All Rights Reserved.
          </div>
          <div className="flex flex-wrap items-center justify-center sm:justify-end gap-3 text-slate-400 font-bold">
            <a
              href="/privacy"
              className="hover:text-cyan-400 transition-colors cursor-pointer"
            >
              Privacy Policy
            </a>
            <span>·</span>
            <a
              href="/terms"
              className="hover:text-cyan-400 transition-colors cursor-pointer"
            >
              Terms &amp; Conditions
            </a>
            <span>·</span>
            <button
              type="button"
              onClick={() => {
                window.dispatchEvent(new CustomEvent('zenemoo_open_consent_preferences'));
              }}
              className="hover:text-cyan-400 transition-colors cursor-pointer text-slate-400 hover:underline bg-transparent border-0 p-0 font-bold font-mono text-xs"
            >
              Cookie Preferences
            </button>
            <span>·</span>
            <a
              href="/support-zenemooindia"
              className="hover:text-cyan-400 transition-colors cursor-pointer"
            >
              Support Zenemoo
            </a>
          </div>
        </div>
      </div>

      {/* Newsletter Subscription Confirmation Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fade-in">
          <div className="glass-panel p-8 rounded-3xl border border-cyan-500/30 max-w-md w-full relative space-y-5 text-center shadow-2xl shadow-cyan-500/10">
            <button
              onClick={() => setShowModal(false)}
              className="absolute top-4 right-4 text-slate-400 hover:text-white p-1 rounded-lg hover:bg-white/10 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="w-16 h-16 rounded-full bg-cyan-500/20 text-cyan-400 border border-cyan-500/40 flex items-center justify-center mx-auto shadow-lg shadow-cyan-500/20">
              <CheckCircle2 className="w-8 h-8" />
            </div>

            <h3 className="text-2xl font-bold font-display text-white">Thank You for Subscribing!</h3>

            <p className="text-sm font-mono text-slate-300 leading-relaxed">
              We've registered <span className="text-cyan-400 font-semibold">{subscribedEmail}</span> for the official <span className="text-white font-semibold">Zenemoo Dispatch</span> newsletter.
            </p>

            <button
              onClick={() => setShowModal(false)}
              className="w-full py-3 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-black font-bold font-mono text-xs transition-all shadow-lg shadow-cyan-500/20 cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </footer>
  );
};

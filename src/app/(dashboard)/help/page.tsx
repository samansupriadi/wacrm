'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { BookOpen, ExternalLink, Mail, MessageCircle } from 'lucide-react';

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

// Inlined at build time (see .env.local.example).
const SUPPORT_WA = (process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP ?? '').replace(
  /\D/g,
  ''
);
const SUPPORT_EMAIL = process.env.NEXT_PUBLIC_SUPPORT_EMAIL ?? '';
const DOCS_URL = process.env.NEXT_PUBLIC_DOCS_URL ?? '';

const FAQ = [
  'connect',
  'template',
  'window',
  'broadcast',
  'billing',
  'team',
] as const;

export default function HelpPage() {
  const t = useTranslations('Help');

  const contacts = [
    SUPPORT_WA && {
      icon: MessageCircle,
      title: t('whatsappTitle'),
      desc: t('whatsappDesc'),
      href: `https://wa.me/${SUPPORT_WA}?text=${encodeURIComponent(t('whatsappPrefill'))}`,
      label: t('whatsappAction'),
    },
    SUPPORT_EMAIL && {
      icon: Mail,
      title: t('emailTitle'),
      desc: SUPPORT_EMAIL,
      href: `mailto:${SUPPORT_EMAIL}`,
      label: t('emailAction'),
    },
    DOCS_URL && {
      icon: BookOpen,
      title: t('docsTitle'),
      desc: t('docsDesc'),
      href: DOCS_URL,
      label: t('docsAction'),
    },
  ].filter(Boolean) as {
    icon: typeof Mail;
    title: string;
    desc: string;
    href: string;
    label: string;
  }[];

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h1 className="text-foreground text-2xl font-semibold tracking-tight">
          {t('title')}
        </h1>
        <p className="text-muted-foreground mt-1 text-sm">{t('description')}</p>
      </div>

      {contacts.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {contacts.map((c) => (
            <Card key={c.title}>
              <CardHeader>
                <CardTitle className="text-foreground flex items-center gap-2 text-base">
                  <c.icon className="text-primary size-4" />
                  {c.title}
                </CardTitle>
                <CardDescription className="text-muted-foreground">
                  {c.desc}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <a
                  href={c.href}
                  target={c.href.startsWith('http') ? '_blank' : undefined}
                  rel="noopener noreferrer"
                  className={cn(
                    buttonVariants({ variant: 'outline', size: 'sm' }),
                    'gap-1.5'
                  )}
                >
                  {c.label}
                  {c.href.startsWith('http') && (
                    <ExternalLink className="size-3.5" />
                  )}
                </a>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-foreground">{t('faqTitle')}</CardTitle>
        </CardHeader>
        <CardContent>
          <Accordion>
            {FAQ.map((k) => (
              <AccordionItem key={k} value={k}>
                <AccordionTrigger>{t(`faq.${k}.q`)}</AccordionTrigger>
                <AccordionContent>
                  <p className="text-muted-foreground text-sm">
                    {t(`faq.${k}.a`)}
                  </p>
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-foreground">{t('linksTitle')}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          {[
            ['/settings?tab=whatsapp', t('linkWhatsapp')],
            ['/settings?tab=templates', t('linkTemplates')],
            ['/settings?tab=billing', t('linkBilling')],
            ['/terms', t('linkTerms')],
            ['/privacy', t('linkPrivacy')],
          ].map(([href, label]) => (
            <Link
              key={href}
              href={href}
              className={buttonVariants({ variant: 'outline', size: 'sm' })}
            >
              {label}
            </Link>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

'use client';
import React from 'react';

import { PanelErrorState } from '@/components/panel/PanelErrorState';
import { CARD_ICON_MAP } from '@/components/panel/settings/SettingsFields';
import { TeamPanel } from '@/components/panel/settings/TeamPanel';

import { DeliveryTab } from './DeliveryTab';
import { FiscalTab } from './FiscalTab';
import { NotificationsCard } from './NotificationsCard';
import { ProductTab } from './ProductTab';
import { SaveBar } from './SaveBar';
import { useSettingsForm } from './settingsForm';
import { SettingsPreviews } from './SettingsPreviews';
import { StorefrontTab } from './StorefrontTab';
import { StoreTab } from './StoreTab';

export default function SettingsPage() {
  const {
    user,
    isAdmin,
    visibleTabs,
    settings,
    set,
    loading,
    loadError,
    saving,
    saved,
    savedAt,
    saveError,
    tab,
    setTab,
    preview,
    setPreview,
    shippingLedger,
    recalculando,
    recalcularCaixa,
    abacateTestKey,
    priceMsg,
    precosPendentes,
    dirty,
    handleSave,
  } = useSettingsForm();

  if (loadError) {
    return (
      <div className="mx-auto max-w-5xl">
        <PanelErrorState onRetry={() => window.location.reload()} />
      </div>
    );
  }

  if (loading) {
    return (
      <div className="mx-auto flex max-w-5xl flex-col gap-3">
        {[1, 2, 3].map(i => (
          <div key={i} className="skeleton border border-mist h-24 rounded-xl" />
        ))}
      </div>
    );
  }

  // O vendedor vê os valores de dinheiro, mas quem muda é o admin
  // (firestore.rules): avisa antes, em vez de só recusar ao salvar.
  const soAdmin = !isAdmin && (
    <p className="rounded-xl bg-warm px-3.5 py-2.5 text-[15px] leading-snug text-mid sm:text-[13px]">
      Só o administrador pode mudar este valor. Se precisar, peça a ele.
    </p>
  );

  return (
    <div className="mx-auto max-w-5xl pb-20">
      {/* Título */}
      <div className="mb-6">
        <h1 className="font-display sr-only text-2xl font-normal text-ink lg:not-sr-only">Configurações</h1>
        <p className="mt-1 text-[15px] leading-snug text-mid sm:text-[14px]">
          Escolha um assunto abaixo. Depois de mudar o que precisa, toque em{' '}
          <strong className="font-semibold text-ink">Salvar alterações</strong>, no fim da tela.
        </p>
        {/* Situação à vista depois que a barra de salvar some. */}
        {savedAt && (
          <p
            className={`mt-2 text-[15px] leading-snug font-semibold sm:text-[14px] ${dirty ? 'text-clay-d' : 'text-emerald-700 dark:text-emerald-400'}`}
          >
            {dirty
              ? 'Você mudou algo depois de salvar. Toque em Salvar alterações.'
              : `Tudo salvo às ${savedAt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}. O site já mostra.`}
          </p>
        )}
      </div>

      {/* Tabs */}
      {/* No celular, duas colunas com todas as abas à vista (antes uma fila
          que rolava de lado escondia "Entrega"); no desktop, uma linha. */}
      <div
        className="mb-8 grid grid-cols-2 gap-1.5 rounded-2xl bg-warm p-1 sm:[grid-template-columns:var(--tab-cols)]"
        style={{ '--tab-cols': `repeat(${visibleTabs.length}, minmax(0, 1fr))` } as React.CSSProperties}
      >
        {visibleTabs.map(t => {
          const TabIcon = CARD_ICON_MAP[t.icon];
          return (
            <button
              key={t.id}
              type="button"
              aria-pressed={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`grid min-h-14 grid-cols-[auto_1fr] items-center gap-x-2.5 rounded-xl px-3 py-2 text-left transition-colors duration-150 sm:flex sm:flex-col sm:gap-1 sm:px-1 sm:py-3 sm:text-center ${
                tab === t.id ? 'bg-ink text-paper shadow-sm' : 'text-mid hover:bg-mist'
              }`}
            >
              {TabIcon && <TabIcon size={20} className={`row-span-2 ${tab === t.id ? 'text-paper' : 'text-mid'}`} />}
              <span className="text-[15px] leading-tight font-bold sm:text-[13px]">{t.label}</span>
              <span className={`text-sm leading-tight sm:text-[12px] ${tab === t.id ? 'text-paper/80' : 'text-mid'}`}>
                {t.sub}
              </span>
            </button>
          );
        })}
      </div>

      {/* ── MINHA LOJA ── */}
      {tab === 'loja' && (
        <>
          <StoreTab settings={settings} set={set} setPreview={setPreview} />
          <div className="mt-5">
            <NotificationsCard />
          </div>
        </>
      )}

      {/* ── VITRINE ── */}
      {/* Dia a dia: a faixa de aviso e o banner. Textos que se escrevem uma
          vez (selos, chamada final, Sobre nós) ficam em "Mais opções". */}
      {tab === 'vitrine' && <StorefrontTab settings={settings} set={set} setPreview={setPreview} />}

      {/* ── PRODUTOS ── */}
      {tab === 'produto' && (
        <ProductTab
          settings={settings}
          set={set}
          setPreview={setPreview}
          isAdmin={isAdmin}
          priceMsg={priceMsg}
          precosPendentes={precosPendentes}
        />
      )}

      {/* ── ENTREGA ── */}
      {tab === 'entrega' && (
        <DeliveryTab
          settings={settings}
          set={set}
          isAdmin={isAdmin}
          soAdmin={soAdmin}
          shippingLedger={shippingLedger}
          recalculando={recalculando}
          recalcularCaixa={recalcularCaixa}
          abacateTestKey={abacateTestKey}
        />
      )}

      {/* ── NOTA FISCAL (admin only) ── */}
      {tab === 'fiscal' && isAdmin && <FiscalTab settings={settings} set={set} user={user} />}

      {/* ── EQUIPE (admin only) ── */}
      {tab === 'equipe' && isAdmin && (
        <div className="flex flex-col gap-5">
          <TeamPanel />
        </div>
      )}

      {/* Botão salvar fixo */}
      {/* No celular e no tablet a barra fixa só aparece com algo a salvar
          (antes "Nenhuma alteração" ocupava ~76px o tempo todo); no tablet
          ficava no fim de uma página de 2600px, agora fica fixa até o lg. */}
      {tab !== 'equipe' && (
        <SaveBar
          dirty={dirty}
          saved={saved}
          saving={saving}
          saveError={saveError}
          precosPendentes={precosPendentes}
          handleSave={handleSave}
        />
      )}

      {/* Previews */}
      <SettingsPreviews settings={settings} preview={preview} setPreview={setPreview} />
    </div>
  );
}

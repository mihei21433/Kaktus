-- Make Over переходит на OpenAI (США) вместо Anthropic и Google: прежние согласия на передачу фото
-- давались другим компаниям, поэтому их нужно подтвердить заново. Готовые разборы и картинки остаются.
update makeover_profiles set ai_consent_at = null, looks_consent_at = null, updated_at = now()
  where ai_consent_at is not null or looks_consent_at is not null;

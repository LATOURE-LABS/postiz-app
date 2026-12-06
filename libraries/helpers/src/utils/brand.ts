// The product name shown to users (pages, e-mails, server messages)
export const brandName = () => {
  return process.env.BRAND_NAME || 'Postiz';
};

// The CLI, the docs and the assistants' directory connectors are published
// under the upstream name: a renamed install does not point to them
export const isUpstreamBrand = () => brandName() === 'Postiz';

// Where users can get the source code of the running version (AGPL §13):
// an install running modified code must point it at its own repository
export const sourceCodeUrl = () => {
  return process.env.SOURCE_CODE_URL || 'https://github.com/gitroomhq/postiz-app';
};

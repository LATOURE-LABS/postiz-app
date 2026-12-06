import { isUpstreamBrand } from '@gitroom/helpers/utils/brand';

// Where local or private files go instead of a URL: the CLI and the docs only
// exist under the upstream name
export const localUploadRoutes = (short = false) =>
  isUpstreamBrand()
    ? short
      ? 'the Postiz CLI (postiz upload) or POST /public/v1/upload'
      : 'the Postiz CLI (postiz upload, https://docs.postiz.com/cli/introduction) or the public API (POST /public/v1/upload with an API key, https://docs.postiz.com/public-api/introduction)'
    : short
    ? 'POST /public/v1/upload or the media library of the app'
    : 'the public API (POST /public/v1/upload with an API key) or the media library of the app';

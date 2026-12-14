import styled from 'styled-components/macro';

export const HeaderPost = styled.div``;

export const PostContent = styled.fieldset`
  padding: 0;
  margin: 0;
  border: 0;
  min-width: 0;

  & form {
    padding: 0.5rem;

    & button.submit,
    button.add-later {
      margin: 1rem 0;
      background: rgb(77, 185, 88);
      border: none;
      color: #fff;
      cursor: pointer;
      font-family: inherit;
      font-weight: 600;
      padding: 0 20px;
      position: relative;
      transition: background 0.12s ease-out;
      border-radius: 8px;
      font-size: 13px;
      height: 42px;
      width: 30%;
      margin-right: 20px;

      &:disabled {
        background: rgb(154, 215, 160);
      }
    }
  }

  & .photo-count {
    display: inline-block;
    margin: 0 0 12px;
    font-size: 14px;
    color: #354939;
  }

  & .add-later-wrapper {
    display: inline;
    position: relative;
  }

  & .title,
  & .text {
    width: 100%;
  }

  & .text {
    height: calc((-20rem + 85vh) * 2);
  }

  & input,
  select {
    position: relative;
    z-index: 2;
    float: left;
    width: 100%;
    margin-bottom: 0;
    display: table-cell;
    padding: 6px 12px;
    border: 1px solid #ccc;
    margin: 0;
  }

  & .prefix input,
  & .input-group-addon.prefix {
    border-radius: 0px 4px 4px 0px;
  }

  & .prefix .input-group-addon {
    border-right: 0;
    border-radius: 4px 0px 0px 4px;
  }

  & .input-group-addon {
    padding: 6px 12px;
    font-size: 16px;
    font-weight: 400;
    line-height: 1;
    color: #555;
    text-align: center;
    background-color: #eee;
    border: 1px solid #ccc;
    width: 1%;
    white-space: nowrap;
    vertical-align: middle;
    display: table-cell;

    &.prefix {
      border-radius: 4px 0px 0px 4px;
      border-right: 0;
    }
  }

  & .articleImage {
    position: relative;
    display: table;
    border-collapse: separate;
    margin-bottom: 0;

    /* Приховати оригінальний input file */
    .input-file {
      display: none;
    }

    & .warning {
      color: #333;
      font-size: 12px;
    }

    /* Стилізуємо кастомний кнопку для вибору файлу */
    .custom-file-upload {
      border: 1px solid #ccc;
      display: inline-block;
      padding: 6px 12px;
      cursor: pointer;
      background-color: #f0f0f0;
      color: #333;
    }

    /* Стилізуємо текст */
    .custom-file-upload span {
      font-size: 16px;
    }

    /* Приховати текст від оригінального input file */
    .input-file + .custom-file-upload {
      display: inline-block;
    }

    /* Стилізуємо підкреслення при наведенні на кнопку */
    .custom-file-upload:hover {
      text-decoration: underline;
    }

    #article-img {
      display: block;
      max-width: min(100%, 320px);
      height: auto;
    }

    .cover-image-details {
      display: grid;
      gap: 0.375rem;
      margin-block: 0.5rem;
    }

    .file-name {
      margin-top: 10px;
      font-size: 14px;
      color: #666;
    }
  }

  & .input-group {
    position: relative;
    display: table;
    border-collapse: separate;
    margin-bottom: 1rem;
  }

  & .inline-image-controls {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.5rem;

    small {
      color: #444;
    }
  }

  & .inline-image-action {
    border: 1px solid #aaa;
    border-radius: 4px;
    padding: 6px 12px;
    background-color: #f0f0f0;
    color: #222;

    &:hover {
      background-color: #e4e4e4;
    }
  }

  & .textarea {
    padding-top: 1rem;
    height: calc(100% - 4rem);
  }

  & .smallInput::placeholder {
    font-size: 1rem;
    font-weight: 500;
  }

  & .smallInput {
    padding: 0.5rem;
    font-size: 1rem;
  }

  & .optionInput {
    adding: 0.5rem;
    font-size: 1rem;
  }

  & img {
    width: 100px;
    height: 100px;
    display: block;
  }
  & iframe {
    width: 45%;
    height: 300px;
  }

  .article-table-editor {
    border: 1px solid #dce1d7;
    border-radius: 8px;
    display: grid;
    gap: 8px;
    margin: 12px 0;
    padding: 12px;
    textarea { width: 100%; font: 13px/1.5 monospace; }
    .article-table-grid { overflow: auto; max-height: 280px; }
    .article-table-grid-row { display: grid; min-width: fit-content; gap: 4px; margin-bottom: 4px; }
    .article-table-grid-row input { width: 100%; min-width: 0; }
    .article-table-grid-row:first-child { background: #eef1e8; }
  }
  .ql-article-table {
    margin: 12px 0;
    overflow-x: auto;
    table { width: 100%; border-collapse: collapse; }
    td, th { border-bottom: 1px solid #e6eae2; padding: 7px 10px; text-align: left; }
    thead th { background: #eef1e8; }
    caption { text-align: left; font-weight: 600; }
  }
`;

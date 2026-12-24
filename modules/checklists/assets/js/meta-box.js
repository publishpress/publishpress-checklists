/**
 * @package PublishPress
 * @author PublishPress
 *
 * Copyright (C) 2018 PublishPress
 *
 * ------------------------------------------------------------------------------
 * Based on Edit Flow
 * Author: Daniel Bachhuber, Scott Bressler, Mohammad Jangda, Automattic, and
 * others
 * Copyright (c) 2009-2016 Mohammad Jangda, Daniel Bachhuber, et al.
 * ------------------------------------------------------------------------------
 *
 * This file is part of PublishPress
 *
 * PublishPress is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * PublishPress is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with PublishPress.  If not, see <http://www.gnu.org/licenses/>.
 */

(function ($, window, document, counter) {
  'use strict';

  /**
   * This variable is deprecated. Use ppChecklists instead.
   * Added here just for backward compatibility with other
   * plugins.
   *
   * @deprecated 1.4.0
   */
  window.objectL10n_checklist_requirements = ppChecklists;

  /*----------  Handler  ----------*/

  /**
   * Object for handling the requirements in the post form.
   * @type {Object}
   */
  var PP_Checklists = {
    /**
     * Constant for the event validate_requirements
     * @type {String}
     */
    EVENT_VALIDATE_REQUIREMENTS: 'pp-checklists:validate_requirements',

    /**
     * Constant for the event tick. Triggered by a setInterval
     * @type {String}
     */
    EVENT_TIC: 'pp-checklists:tic',

    /**
     * Constant for the event update_requirement_state
     * @type {String}
     */
    EVENT_UPDATE_REQUIREMENT_STATE: 'pp-checklists:update_requirement_state',

    /**
     * Constant for the event toggle_custom_item
     * @type {String}
     */
    EVENT_TOGGLE_CUSTOM_ITEM: 'pp-checklists:toggle_custom_item',

    /**
     * Constant for the event tinymce_loaded
     * @type {String}
     */
    EVENT_TINYMCE_LOADED: 'pp-checklists:tinymce_loaded',

    /**
     * Constant for the interval of the tic event
     * @type {Number}
     */
    TIC_INTERVAL: 300,

    /**
     * List of interface elements
     * @type {Object}
     */
    elems: {
      original_post_status: $('#original_post_status'),
      post_status: $('#post_status'),
      publish_button: $('#publish'),
      document: $(document),
    },

    /**
     * Stores the states for the object.
     * @type {Object}
     */
    state: {
      /**
       * Flag for the publishing state
       * @type {boolean}
       */
      is_publishing: false,

      /**
       * Flag for the confirmed state
       * @type {boolean}
       */
      is_confirmed: false,

      /**
       * Flag for the should_block state
       * @type {boolean}
       */
      should_block: false,

      /**
       * Flag to say the validate method is already being executed.
       * @type {boolean}
       */
      is_validating: false,

      /**
       * Element that had focus before a checklist modal opened
       * @type {Element|null}
       */
      modal_return_focus: null,
    },

    /**
     * Returns whether the Gutenberg publish sidebar is open.
     *
     * @return {boolean} True if the publish sidebar is open.
     */
    get_is_publish_sidebar_opened: function () {
      if (typeof wp.data === 'undefined') {
        return false;
      }

      var editorStore = wp.data.select('core/editor');
      if (editorStore && typeof editorStore.isPublishSidebarOpened === 'function') {
        return editorStore.isPublishSidebarOpened();
      }

      // The selector lived in core/edit-post before WordPress 6.6.
      var editPostStore = wp.data.select('core/edit-post');
      return editPostStore && typeof editPostStore.isPublishSidebarOpened === 'function'
        ? editPostStore.isPublishSidebarOpened()
        : false;
    },

    /**
     * Initialize the object and events
     * @return {void}
     */
    init: function () {
      // Create a custom event
      this.elems.document.on(
        this.EVENT_VALIDATE_REQUIREMENTS,
        function (event) {
          this.validate_requirements(event);
        }.bind(this),
      );

      // On clicking the submit button
      this.elems.publish_button.click(
        function () {
          this.state.is_publishing = true;
        }.bind(this),
      );

      // On clicking the confirmation button in the modal window
      this.elems.document.on(
        'confirmation',
        '.remodal',
        function () {
          this.state.is_confirmed = true;

          // Trigger the publish button
          this.elems.publish_button.trigger('click');

          // For some reason, adding this again after the click is trigged solved the acf conflict issue https://github.com/publishpress/PublishPress-Checklists/issues/506
          this.state.is_confirmed = true;
        }.bind(this),
      );

      // The user dismissed the modal with No, Escape or the close button. The
      // submission was blocked, so put the form back in a state the user can act on.
      this.elems.document.on(
        'closed',
        '.remodal',
        function (event) {
          if (event.reason === 'confirmation') {
            return;
          }

          this.state.is_confirmed = false;
          this.state.is_publishing = false;
          this.state.should_block = false;

          this.restore_submit_buttons();
        }.bind(this),
      );

      this.init_modal_focus();

      if (!this.is_gutenberg_active()) {
        // Hook to the submit button
        $('form#post').submit(
          function (event) {
            //do not trigger for preview action
            if ($('input#wp-preview').val() === 'dopreview') {
              return true;
            }

            // Reset the should_block state
            this.state.should_block = false;

            this.elems.document.trigger(this.EVENT_VALIDATE_REQUIREMENTS);

            return !this.state.should_block;
          }.bind(this),
        );
      } else {
        $(document).on(
          this.EVENT_TIC,
          function (event) {
            if (this.state.is_validating !== false) {
              return;
            }

            var isSidebarOpened = this.get_is_publish_sidebar_opened();

            if (isSidebarOpened && !this.state.is_validating) {
              this.elems.document.trigger(this.EVENT_VALIDATE_REQUIREMENTS);
            }
          }.bind(this),
        );
      }

      // Hook to the requirement items
      $('[id^=pp-checklists-req]').on(
        this.EVENT_UPDATE_REQUIREMENT_STATE,
        function (event, state) {
          this.update_requirement_icon(state, $(event.target));
        }.bind(this),
      );

      // Add event to the custom items
      $('.pp-checklists-custom-item').click(
        function (event) {
          var target = $(event.target).closest('li')[0];

          if (typeof target !== 'undefined') {
            this.elems.document.trigger(this.EVENT_TOGGLE_CUSTOM_ITEM, $(target));
          }
        }.bind(this),
      );

      // Custom items expose role="checkbox" on their label, so Space and Enter toggle them
      $('#pp-checklists-req-box .pp-checklists-custom-item > .status-label').on('keydown', function (event) {
        if (event.key === ' ' || event.key === 'Spacebar' || event.key === 'Enter') {
          event.preventDefault();
          $(this).trigger('click');
        }
      });

      // Add event to the button custom items
      this.elems.document.on(
        'click',
        '.pp-checklists-req .pp-checklists-check-item',
        function (event) {
          event.preventDefault();
          var target = $(event.target);
          var target_li = target.closest('li');
          var global_this = this;

          if (target.closest('.pp-checklists-check-item').attr('aria-disabled') === 'true') {
            return;
          }

          $('.pp-checklists-req').find('.request-response').html('');

          if (typeof target_li !== 'undefined') {
            // aria-disabled instead of disabled keeps focus on the button during the request
            target_li.find('.pp-checklists-check-item').attr({'aria-disabled': 'true', 'aria-busy': 'true'});
            target_li.find('.spinner').addClass('is-active');

            var data = {
              action: 'pp_checklists_' + target_li.attr('data-source') + '_requirement',
              requirement: ppChecklists.requirements[target_li.attr('data-id')],
              content: PP_Checklists.get_editor_content(),
              nonce: ppChecklists.nonce,
            };

            $.post(ajaxurl, data, function (response) {
              var response_raw_content = response.content;
              var response_content = response_raw_content.replace(/\n/g, '<br>');
              if (response.yes_no == 'yes') {
                $('#pp-checklists-req-' + target_li.attr('data-id'))
                  .find('.dashicons')
                  .removeClass('dashicons-yes');
                global_this.elems.document.trigger(
                  global_this.EVENT_TOGGLE_CUSTOM_ITEM,
                  $('#pp-checklists-req-' + target_li.attr('data-id')),
                );
              } else if (response.yes_no == 'no') {
                $('#pp-checklists-req-' + target_li.attr('data-id'))
                  .find('.dashicons')
                  .addClass('dashicons-yes');
                global_this.elems.document.trigger(
                  global_this.EVENT_TOGGLE_CUSTOM_ITEM,
                  $('#pp-checklists-req-' + target_li.attr('data-id')),
                );
              }
              target_li
                .find('.request-response')
                .html(global_this.get_check_response_notice(response_content, 'notice-success'));
              target_li.find('.pp-checklists-check-item').removeAttr('aria-disabled aria-busy');
              target_li.find('.spinner').removeClass('is-active');
            }).fail(function (jqXHR, textStatus, errorThrown) {
              target_li
                .find('.request-response')
                .html(global_this.get_check_response_notice(
                  $('<div>').text(errorThrown + ' ' + textStatus).html(),
                  'notice-error',
                ));
              target_li.find('.pp-checklists-check-item').removeAttr('aria-disabled aria-busy');
              target_li.find('.spinner').removeClass('is-active');
            });
          }
        }.bind(this),
      );

      // On clicking the confirmation button in the modal window
      this.elems.document.on(
        this.EVENT_TOGGLE_CUSTOM_ITEM,
        function (event, item) {
          var $item = $(item),
            customIcons = ppChecklists.customIcons || {},
            completeIcon = customIcons.complete || 'dashicons-yes',
            checked = $item.children('.dashicons').hasClass(completeIcon);

          this.set_custom_item_state($item, !checked);
          this.save_custom_item_state($item, !checked);
        }.bind(this),
      );

      if (this.is_block_editor_checklist()) {
        // Ticks made by other editors (real-time collaboration) arrive as post meta.
        $(document).on(
          this.EVENT_TIC,
          function () {
            this.sync_custom_items_from_meta();
          }.bind(this),
        );

        this.init_custom_items_heartbeat();
      }

      // Start the tic event
      setInterval(
        function () {
          $(document).trigger(this.EVENT_TIC);
        }.bind(this),
        this.TIC_INTERVAL,
      );
    },

    /**
     * Updates the state of a task the user ticks by hand (custom tasks,
     * OpenAI tasks, "Approved by").
     *
     * @param  {Object}  $item
     * @param  {Boolean} is_completed
     * @return {void}
     */
    set_custom_item_state: function ($item, is_completed) {
      var $icon = $item.children('.dashicons'),
        customIcons = ppChecklists.customIcons || {},
        completeIcon = customIcons.complete || 'dashicons-yes',
        incompleteIcon = customIcons.incomplete || 'dashicons-no';

      this.set_requirement_a11y_state($item, is_completed);

      $icon.removeClass(is_completed ? incompleteIcon : completeIcon);
      $icon.addClass(is_completed ? completeIcon : incompleteIcon);
      $item.toggleClass('status-yes', is_completed);
      $item.toggleClass('status-no', !is_completed);
      $item.find('.ppch_item_requirement').val(is_completed ? 'yes' : 'no');
      $item.children('input[type="hidden"]').val(is_completed ? 'yes' : 'no');

      wp.hooks.doAction('pp-checklists.requirements-updated', $item);
    },

    /**
     * Whether the checklist runs in the block editor, where it has no meta box
     * and tasks ticked by hand are saved as post meta.
     *
     * @return {Boolean}
     */
    is_block_editor_checklist: function () {
      return !!ppChecklists.is_block_editor_checklist && this.is_gutenberg_active();
    },

    /**
     * Returns the edited post meta in the block editor, or null.
     *
     * @return {Object|null}
     */
    get_edited_post_meta: function () {
      var meta = wp.data.select('core/editor').getEditedPostAttribute('meta');

      return meta && typeof meta === 'object' ? meta : null;
    },

    /**
     * Returns the REST post meta key of a task ticked by hand, or '' when the
     * post has no such meta (for example a task added by another plugin).
     *
     * @param  {String} id Requirement id
     * @return {String}
     */
    get_custom_item_meta_key: function (id) {
      if (!this.is_block_editor_checklist()) {
        return '';
      }

      var requirement = ppChecklists.requirements ? ppChecklists.requirements[id] : null,
        meta = this.get_edited_post_meta();

      if (!requirement || !requirement.meta_key || !meta || !(requirement.meta_key in meta)) {
        return '';
      }

      return requirement.meta_key;
    },

    /**
     * In the block editor, saves a task the user ticked by hand.
     *
     * Tasks with REST post meta are saved as an edit of that meta: the editor
     * saves it with the post, and real-time collaboration shares it with the
     * other editors. Other tasks (restricted tasks such as "Approved by", and
     * tasks of post types without REST post meta) are saved right away through
     * admin-ajax, which checks that this user may tick them. See CustomItemsMeta.
     *
     * @param  {Object}  $item
     * @param  {Boolean} is_completed
     * @return {void}
     */
    save_custom_item_state: function ($item, is_completed) {
      if (!this.is_block_editor_checklist()) {
        return;
      }

      var value = is_completed ? 'yes' : 'no',
        key = this.get_custom_item_meta_key($item.attr('data-id'));

      if (!key) {
        this.save_custom_item_now($item, value);
        return;
      }

      if (this.get_edited_post_meta()[key] === value) {
        return;
      }

      var edit = {};
      edit[key] = value;

      wp.data.dispatch('core/editor').editPost({meta: edit});
    },

    /**
     * Requests to save a task through admin-ajax, by requirement id. Each one
     * waits for the previous one, so the last click is the one that is saved.
     *
     * @type {Object}
     */
    custom_item_requests: {},

    /**
     * Saves a task through admin-ajax. If the save fails, the task goes back
     * to its previous state and the user is told.
     *
     * @param  {Object} $item
     * @param  {String} value 'yes' or 'no'
     * @return {void}
     */
    save_custom_item_now: function ($item, value) {
      var id = $item.attr('data-id'),
        $input = $item.children('input[name^="_PPCH_custom_item["]'),
        item_id = $input.length ? $input.attr('name').slice('_PPCH_custom_item['.length, -1) : id,
        items = {},
        previous = this.custom_item_requests[id];

      items[item_id] = value;

      var send = function () {
        return $.post(ajaxurl, {
          action: 'pp_checklists_save_custom_items',
          post_id: wp.data.select('core/editor').getCurrentPostId(),
          items: items,
          nonce: ppChecklists.nonce,
        }).then(
          function (response) {
            if (!response || !response.success) {
              return $.Deferred().reject().promise();
            }
          },
        ).fail(
          function () {
            this.set_custom_item_state($item, value !== 'yes');
            this.notify_custom_item_save_error();
          }.bind(this),
        );
      }.bind(this);

      var request = previous ? previous.then(send, send) : send();

      this.custom_item_requests[id] = request;

      request.always(
        function () {
          if (this.custom_item_requests[id] === request) {
            delete this.custom_item_requests[id];
          }
        }.bind(this),
      );
    },

    /**
     * @return {void}
     */
    notify_custom_item_save_error: function () {
      var message = ppChecklists.custom_item_save_error || '';

      if (wp.data && wp.data.dispatch('core/notices')) {
        wp.data.dispatch('core/notices').createErrorNotice(message, {
          id: 'pp-checklists-custom-item-save',
          isDismissible: true,
        });
      } else if (wp.a11y && wp.a11y.speak) {
        wp.a11y.speak(message, 'assertive');
      }
    },

    /**
     * Shows the post meta state of the tasks ticked by hand, which another
     * editor may have changed.
     *
     * @return {void}
     */
    sync_custom_items_from_meta: function () {
      var meta = this.get_edited_post_meta();

      if (!meta) {
        return;
      }

      $.each(
        ppChecklists.requirements || {},
        function (id, requirement) {
          if (!requirement || !requirement.meta_key || !(requirement.meta_key in meta)) {
            return;
          }

          var $item = $('#pp-checklists-req-' + id),
            is_completed = meta[requirement.meta_key] === 'yes';

          if ($item.length === 0 || $item.hasClass('status-yes') === is_completed) {
            return;
          }

          this.set_custom_item_state($item, is_completed);
        }.bind(this),
      );
    },

    /**
     * Shows the saved state of the tasks saved through admin-ajax, which
     * another editor of the post may have changed. The Heartbeat API brings it.
     *
     * @return {void}
     */
    init_custom_items_heartbeat: function () {
      $(document).on('heartbeat-send', function (event, data) {
        data.ppch_custom_items = {post_id: wp.data.select('core/editor').getCurrentPostId()};
      });

      $(document).on(
        'heartbeat-tick',
        function (event, data) {
          if (!data || !data.ppch_custom_items) {
            return;
          }

          $.each(
            data.ppch_custom_items,
            function (id, value) {
              var $item = $('#pp-checklists-req-' + id),
                is_completed = value === 'yes';

              // Skip tasks with REST post meta (real-time collaboration shares those)
              // and tasks this user's own save is still sending.
              if (
                $item.length === 0
                || this.get_custom_item_meta_key(id)
                || this.custom_item_requests[id]
                || $item.hasClass('status-yes') === is_completed
              ) {
                return;
              }

              this.set_custom_item_state($item, is_completed);
            }.bind(this),
          );
        }.bind(this),
      );
    },

    /**
     * Check if the current post is already published
     * @return {Boolean} True if published.
     */
    is_published: function () {
      return 'publish' === this.elems.original_post_status.val();
    },

    /**
     * Check if the current post status is pending
     * @return {Boolean} True if pending.
     */
    is_pending: function () {
      return 'pending' === this.elems.original_post_status.val();
    },

    /**
     * Check if the current post status is draft
     * @return {Boolean} True if draft.
     */
    /**
     * Returns the Remodal instance of one of the checklist modals, or null when
     * the modal is not on the page.
     *
     * @param  {String} id The data-remodal-id of the modal
     * @return {Object|null}
     */
    get_modal: function (id) {
      var $modal = $('[data-remodal-id=' + id + ']');

      return $modal.length > 0 ? $modal.remodal() : null;
    },

    /**
     * Both modals share a single overlay element, so opening one while the other
     * is not fully closed leaves Remodal in a state it never recovers from.
     *
     * @return {Boolean}
     */
    is_any_modal_open: function () {
      var ids = ['pp-checklists-modal-alert', 'pp-checklists-modal-confirm'],
        instance;

      for (var i = 0; i < ids.length; i++) {
        instance = this.get_modal(ids[i]);

        if (instance && instance.getState() !== 'closed') {
          return true;
        }
      }

      return false;
    },

    /**
     * Fills and opens one of the checklist modals, unless one is already open.
     *
     * @param  {String} id              The data-remodal-id of the modal
     * @param  {String} contentSelector Selector of the element holding the message
     * @param  {String} message         The message to display
     * @return {void}
     */
    open_modal: function (id, contentSelector, message) {
      if (this.is_any_modal_open()) {
        return;
      }

      var instance = this.get_modal(id);

      if (!instance) {
        return;
      }

      $(contentSelector).html(message);

      // Remember where focus was so it can go back there when the modal closes
      this.state.modal_return_focus = document.activeElement;
      instance.open();
    },

    /**
     * Updates the text alternatives of a requirement item and announces the
     * change to screen readers. Only real state changes are announced, so the
     * periodic re-validation stays silent.
     *
     * @param  {Object}  $item        The requirement <li>
     * @param  {Boolean} is_completed The new state
     * @return {void}
     */
    set_requirement_a11y_state: function ($item, is_completed) {
      if (!$item || $item.length === 0) {
        return;
      }

      var was_completed = $item.hasClass('status-yes'),
        $label = $item.children('.status-label');

      $item.find('.ppch-status-text').text(
        (is_completed ? ppChecklists.a11y_status_completed : ppChecklists.a11y_status_not_completed) + ':'
      );

      if ($label.is('[role="checkbox"]')) {
        $label.attr('aria-checked', is_completed ? 'true' : 'false');
      }

      if (was_completed === is_completed || typeof wp === 'undefined' || !wp.a11y || !wp.a11y.speak) {
        return;
      }

      var label_text = $label.clone().find('.screen-reader-text, .required').remove().end().text().trim();

      wp.a11y.speak(
        label_text + ': ' + (is_completed ? ppChecklists.a11y_completed : ppChecklists.a11y_not_completed),
        'polite'
      );
    },

    /**
     * Builds the dismissible notice shown below a "Check Now" button.
     *
     * @param  {String} content    HTML content of the notice
     * @param  {String} type_class notice-success or notice-error
     * @return {String}
     */
    get_check_response_notice: function (content, type_class) {
      return (
        '<div class="ppch-message notice is-dismissible ' + type_class + '"><p>' +
        content +
        '</p><button type="button" class="notice-dismiss" onclick="this.closest(\'.ppch-message\').remove();"><span class="screen-reader-text">' +
        ppChecklists.a11y_dismiss_notice +
        '</span></button></div>'
      );
    },

    /**
     * Keeps keyboard focus inside an open checklist modal and returns it to
     * where it was once the modal closes. Remodal does neither on its own.
     *
     * @return {void}
     */
    init_modal_focus: function () {
      this.elems.document.on(
        'opened',
        '.remodal',
        function (event) {
          $(event.target).find('button').first().trigger('focus');
        },
      );

      this.elems.document.on(
        'keydown',
        '.remodal.pp-checklists-modal',
        function (event) {
          if (event.key !== 'Tab') {
            return;
          }

          var $buttons = $(this).find('button:visible'),
            first = $buttons.get(0),
            last = $buttons.get($buttons.length - 1);

          if (!first) {
            return;
          }

          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
          } else if ($buttons.index(document.activeElement) === -1) {
            event.preventDefault();
            first.focus();
          }
        },
      );

      this.elems.document.on(
        'closed',
        '.remodal',
        function (event) {
          if (event.reason === 'confirmation') {
            return;
          }

          var $target = $(this.state.modal_return_focus);

          if (!$target.length || !$target.is(':visible')) {
            $target = this.elems.publish_button;
          }

          $target.trigger('focus');
          this.state.modal_return_focus = null;
        }.bind(this),
      );
    },

    /**
     * Puts the submit box back in a usable state after a blocked submission.
     *
     * The handler in wp-admin/js/post.js disables the submit buttons and starts the
     * spinner as soon as the form is submitted, and it never restores them when
     * another handler blocks the submission.
     *
     * @return {void}
     */
    restore_submit_buttons: function () {
      if (PP_Checklists.is_gutenberg_active()) {
        return;
      }

      var $submitpost = $('#submitpost');

      $submitpost.find(':submit, a.submitdelete, #post-preview').removeClass('disabled');
      $submitpost.find('.spinner').removeClass('is-active');

      if (typeof wp !== 'undefined' && wp.autosave && wp.autosave.server) {
        wp.autosave.server.resume();
      }
    },

    is_draft: function () {
      return (
        'draft' === this.elems.original_post_status.val() || 'auto-draft' === this.elems.original_post_status.val()
      );
    },

    /**
     * Validates the requirements and show the warning, blocking or not the
     * submission, according to the config. Returns false if the submission
     * should be blocked.
     *
     * @param  {[type]} event
     * @return {Boolean}
     */
    validate_requirements: function (event) {
      this.state.is_validating = true;
      this.state.should_block = false;

      // Bypass all checks because the confirmation button was clicked.
      if (this.state.is_confirmed) {
        this.state.is_confirmed = false;
        this.state.is_validating = false;

        return;
      }

      var uncheckedItems = {
        block: [],
        warning: [],
      };

      /**
       * Check the element of the requirement, to see if it is marked
       * as incomplete.
       *
       * @param  {Object} $req The DOM element
       * @param  {Array}  list The list to inject the requirement, if incomplete
       * @return {void}
       */
      var checkRequirement = function ($reqElem, list) {
        if ($reqElem.hasClass('status-no')) {
          // Check if the requirement is not ok
          var $uncheckedRequirements = $reqElem.find('.status-label');

          if ($uncheckedRequirements.length > 0) {
            list.push($uncheckedRequirements.html().trim());
          }
        }
      }.bind(this);

      var checkRequirementAction = function (actionType) {
        var $elems = $('.pp-checklists-req.metabox-req.pp-checklists-' + actionType);

        for (var i = 0; i < $elems.length; i++) {
          checkRequirement($($elems[i]), uncheckedItems[actionType]);
        }
      }.bind(this);

      // Check if any of the requirements is set to trigger warnings
      checkRequirementAction('warning');
      checkRequirementAction('block');

      if (this.is_gutenberg_active()) {
        this.state.is_publishing = this.get_is_publish_sidebar_opened();
      }

      var originalPostStatus = this.elems.original_post_status.val(),
        isPublishingThePost = this.state.is_publishing,
        isUpdatingPublishedPost = this.getCurrentPostStatus() === 'publish' && originalPostStatus === 'publish';

      if (isPublishingThePost || isUpdatingPublishedPost) {
        var showBlockMessage = uncheckedItems.block.length > 0,
          showWarning = uncheckedItems.warning.length > 0,
          gutenbergLockName = 'pp-checklists';

        if (showWarning || showBlockMessage) {
          this.state.should_block = true;

          var message = '';

          if (showBlockMessage) {
            if (PP_Checklists.is_gutenberg_active()) {
              PP_Checklists.lock_publishing(gutenbergLockName);
              wp.hooks.doAction('pp-checklists.update-failed-requirements', uncheckedItems);
            } else {
              if (isUpdatingPublishedPost) {
                message = ppChecklists.msg_missed_required_updating;
              } else {
                message = ppChecklists.msg_missed_required_publishing;
              }

              message +=
                '<div class="pp-checklists-modal-list"><ul><li>' +
                uncheckedItems.block.join('</li><li>') +
                '</li></ul></div>';

              if (uncheckedItems.warning.length > 0) {
                if (isUpdatingPublishedPost) {
                  message += ppChecklists.msg_missed_important_updating;
                } else {
                  message += ppChecklists.msg_missed_important_publishing;
                }

                message +=
                  '<div class="pp-checklists-modal-list"><ul><li>' +
                  uncheckedItems.warning.join('</li><li>') +
                  '</li></ul></div>';
              }

              // Display the alert
              PP_Checklists.open_modal(
                'pp-checklists-modal-alert',
                '#pp-checklists-modal-alert-content',
                message,
              );
            }
          } else if (showWarning) {
            if (PP_Checklists.is_gutenberg_active()) {
              PP_Checklists.unlock_publishing(gutenbergLockName);
              wp.hooks.doAction('pp-checklists.update-failed-requirements', uncheckedItems);
            } else {
              // Only display a warning. The list is introduced by a heading, so the
              // user can tell what the items below the question actually are.
              var question = isUpdatingPublishedPost
                ? ppChecklists.msg_missed_optional_updating
                : ppChecklists.msg_missed_optional_publishing;

              message =
                '<p class="pp-checklists-modal-heading">' +
                ppChecklists.msg_recommendations_heading +
                '</p>' +
                '<div class="pp-checklists-modal-list"><ul><li>' +
                uncheckedItems.warning.join('</li><li>') +
                '</li></ul></div>' +
                '<p class="pp-checklists-modal-question">' +
                question +
                '</p>';

              // Display the confirm
              PP_Checklists.open_modal(
                'pp-checklists-modal-confirm',
                '#pp-checklists-modal-confirm-content',
                message,
              );
            }
          }
        } else {
          if (PP_Checklists.is_gutenberg_active()) {
            PP_Checklists.unlock_publishing(gutenbergLockName);
            wp.hooks.doAction('pp-checklists.update-failed-requirements', uncheckedItems);
          }

          this.state.is_publishing = false;
          this.state.is_validating = false;

          return;
        }
      } else {
        // we only need the failed counts to be triggered for panel validation
        wp.hooks.doAction('pp-checklists.update-failed-requirements', uncheckedItems);
      }

      this.state.is_publishing = false;
      this.state.is_validating = false;
    },

    /**
     * Names of the active publish locks.
     *
     * @type {Object}
     */
    publish_locks: {},

    /**
     * Disable the Gutenberg Publish/Update buttons without locking post saving.
     *
     * core/editor lockPostSaving() also disables "Save draft" and Ctrl+S since
     * WordPress 7.1, so drafts could not be saved while a requirement was not met.
     * Publishing is still blocked by the savePost() filter in gutenberg-panel.jsx.
     *
     * @param  {String} lockName
     * @return {void}
     */
    lock_publishing: function (lockName) {
      this.publish_locks[lockName] = true;
      $('body').addClass('ppch-publish-locked');
    },

    /**
     * Release a lock added by lock_publishing().
     *
     * @param  {String} lockName
     * @return {void}
     */
    unlock_publishing: function (lockName) {
      delete this.publish_locks[lockName];

      if (Object.keys(this.publish_locks).length === 0) {
        $('body').removeClass('ppch-publish-locked');
      }
    },

    /**
     * Exposes the visual "locked" and "warning" states of the publish buttons to
     * assistive technology. Runs on every tic because the block editor re-renders
     * its button and drops attributes it does not manage.
     *
     * @return {void}
     */
    sync_publish_button_a11y: function () {
      var $body = $('body'),
        is_locked = $body.hasClass('ppch-publish-locked'),
        has_warning = is_locked || $body.hasClass('ppch-show-publishing-warning-icon'),
        note_id = 'ppch-publish-requirements-note',
        $buttons = $('#publish, .editor-post-publish-button');

      if (has_warning && $('#' + note_id).length === 0) {
        $('<span>', {id: note_id, 'class': 'screen-reader-text'})
          .text(ppChecklists.title_warning_icon)
          .appendTo($body);
      }

      $buttons.each(function () {
        var $button = $(this),
          described_by = ($button.attr('aria-describedby') || '').split(/\s+/).filter(function (id) {
            return id && id !== note_id;
          });

        if (has_warning) {
          described_by.push(note_id);
        }

        if (described_by.length) {
          $button.attr('aria-describedby', described_by.join(' '));
        } else {
          $button.removeAttr('aria-describedby');
        }
      });

      var $block_button = $('.editor-post-publish-button');

      if (is_locked) {
        $block_button.attr('aria-disabled', 'true').data('ppch-aria-disabled', true);
      } else if ($block_button.data('ppch-aria-disabled')) {
        $block_button.removeAttr('aria-disabled').removeData('ppch-aria-disabled');
      }
    },

    getCurrentPostStatus: function () {
      if (PP_Checklists.is_gutenberg_active()) {
        return wp.data.select('core/editor').getEditedPostAttribute('status');
      } else {
        return this.elems.post_status.val();
      }
    },

    /**
     * Updates the icon in the requirement checklist according to the
     * current state.
     *
     * @param  {Boolean} is_completed
     * @param  {Object}  $element
     * @return {void}
     */
    update_requirement_icon: function (is_completed, $element) {
      var $icon_element = $element.find('.dashicons');
      
      // Get custom icons from settings or use defaults
      var customIcons = ppChecklists.customIcons || {};
      var completeIcon = customIcons.complete || 'dashicons-yes';
      var incompleteIcon = customIcons.incomplete || 'dashicons-no';

      this.set_requirement_a11y_state($element, !!is_completed);

      if (is_completed) {
        // Ok
        $icon_element.removeClass(incompleteIcon);
        $icon_element.addClass(completeIcon);
        $icon_element.parent().removeClass('status-no');
        $icon_element.parent().addClass('status-yes');
        $element.find('.ppch_item_requirement').val('yes');
        wp.hooks.doAction('pp-checklists.requirements-updated', $element);
      } else {
        // Not ok
        $icon_element.removeClass(completeIcon);
        $icon_element.addClass(incompleteIcon);
        $icon_element.parent().removeClass('status-yes');
        $icon_element.parent().addClass('status-no');
        $element.find('.ppch_item_requirement').val('no');
        wp.hooks.doAction('pp-checklists.requirements-updated', $element);
      }
    },

    /**
     * Check if the value is valid, based on the min and max values.
     * It makes a smarty check based on the following:
     *
     *  - Both same value = exact
     *  - Min not empty, max empty or < min = only min
     *  - Min not empty, max not empty and > min = both min and max
     *  - Min empty, max not empty and > min = only max
     *
     * @param  {Float} count
     * @param  {Float} min_value
     * @param  {Float} max_value
     *
     * @return {Bool}
     */
    check_valid_quantity: function (count, min_value, max_value) {
      // Ensure numeric values; treat NaN or undefined as 0 so blank fields don’t invalidate
      min_value = parseInt(min_value);
      max_value = parseInt(max_value);
      if (isNaN(min_value)) {
        min_value = 0;
      }
      if (isNaN(max_value)) {
        max_value = 0;
      }
      var is_valid = false;

      // Both same value = exact
      if (min_value === max_value) {
        is_valid = count === min_value;
      }

      // Min not empty, max empty or < min = only min
      if (min_value > 0 && max_value < min_value) {
        is_valid = count >= min_value;
      }

      // Min not empty, max not empty and > min = both min and max
      if (min_value > 0 && max_value > min_value) {
        is_valid = count >= min_value && count <= max_value;
      }

      // Min empty, max not empty and > min = only max
      if (min_value === 0 && max_value > min_value) {
        is_valid = count <= max_value;
      }

      return is_valid;
    },

    /**
     * Formats a live count value for display next to a counter task,
     * showing progress against the configured min/max when one is set.
     *
     * @param  {Number} count
     * @param  {Number} min_value
     * @param  {Number} max_value
     *
     * @return {String}
     */
    format_live_count: function (count, min_value, max_value) {
      min_value = parseInt(min_value) || 0;
      max_value = parseInt(max_value) || 0;

      var strings = typeof ppChecklists !== 'undefined' ? ppChecklists : {};

      // Mirror check_valid_quantity(): a maximum lower than the minimum is
      // ignored, so the rule is minimum-only.
      if (min_value > 0 && max_value < min_value) {
        return PP_Checklists.sprintf_live_count(strings.live_count_min || '%1$s, min %2$s', count, min_value);
      }

      if (max_value > 0) {
        return PP_Checklists.sprintf_live_count(strings.live_count_max || '%1$s / %2$s', count, max_value);
      }

      return String(count);
    },

    /**
     * Replaces the %1$s / %2$s placeholders of a localized live count format.
     *
     * @param  {String} format
     * @param  {Number} count
     * @param  {Number} limit
     *
     * @return {String}
     */
    sprintf_live_count: function (format, count, limit) {
      return String(format)
        .replace(/%1\$s|%1\$d/g, String(count))
        .replace(/%2\$s|%2\$d/g, String(limit));
    },

    /**
     * Shows the current live value next to a counter task, both in the
     * metabox list item and in the requirement's label so the Gutenberg
     * sidebar (which renders ppChecklists.requirements[id].label) picks it
     * up too. The original label is cached so repeated updates replace the
     * badge instead of stacking it.
     *
     * @param  {String} requirementId
     * @param  {String} displayText
     *
     * @return {void}
     */
    update_live_count: function (requirementId, displayText) {
      var req = (typeof ppChecklists !== 'undefined') ? ppChecklists.requirements[requirementId] : null;

      if (!req) {
        return;
      }

      if (typeof req.pp_base_label === 'undefined') {
        req.pp_base_label = req.label;
      }

      // displayText may come from a translation, so escape it before it goes
      // into the label HTML that the Gutenberg sidebar renders.
      req.label = req.pp_base_label + ' <span class="pp-checklists-live-count">(' + $('<div>').text(displayText).html() + ')</span>';

      var $statusLabel = $('#pp-checklists-req-' + requirementId).find('.status-label').first();

      if ($statusLabel.length === 0) {
        return;
      }

      var $badge = $statusLabel.find('.pp-checklists-live-count');

      if ($badge.length === 0) {
        $badge = $('<span class="pp-checklists-live-count"></span>');
        var $required = $statusLabel.find('.required').first();

        if ($required.length > 0) {
          $badge.insertBefore($required);
        } else {
          $statusLabel.append($badge);
        }
      }

      $badge.text('(' + displayText + ')');
    },

    /**
     * Returns the hosts that should be treated as internal for the
     * internal/external links checks, localized server-side as
     * ppChecklists.internal_link_hosts. Falls back to the host this script
     * is running on if that wasn't localized (e.g. an older cached copy of
     * the object), matching the previous single-host behaviour.
     *
     * @return {Array}
     */
    get_internal_link_hosts: function () {
      if (typeof ppChecklists !== 'undefined' && Array.isArray(ppChecklists.internal_link_hosts)) {
        // Drop any empty entry a 'publishpress_checklists_internal_link_hosts'
        // filter callback might introduce: an empty string matches every
        // link via indexOf, which would make every link look internal.
        var hosts = ppChecklists.internal_link_hosts.filter(function (host) {
          return typeof host === 'string' && host !== '';
        });

        if (hosts.length > 0) {
          return hosts;
        }
      }

      return [window.location.host];
    },

    /**
     * Normalize the websites argument of the extract_*_links() helpers.
     *
     * Before 2.30.0 it was a single host string, so keep accepting one.
     *
     * @param  {Array|String} websites
     *
     * @return {Array}
     */
    normalize_link_hosts: function (websites) {
      if (typeof websites === 'string') {
        return [websites];
      }

      return Array.isArray(websites) ? websites : PP_Checklists.get_internal_link_hosts();
    },

    /**
     * Check for internal link from content and return result as array
     *
     *  - remove image inside tags so we don't count them as link
     *  - remove element inside <a href></a> to avoid double counting for one link in case of <a href="Link">Link</a>
     *  - check for every valid link and return array
     *  - loop array and return only valid internal links excluding other images url
     *
     * @param  {String} content
     * @param  {Array} links
     * @param  {Array|String} websites Host or hosts treated as internal. Defaults to the
     *                          site's real hosts (localized as
     *                          ppChecklists.internal_link_hosts), which is
     *                          not necessarily the host this admin script is
     *                          running on.
     *
     * @return {Array}
     */
    extract_internal_links: function (content, links = [], websites = PP_Checklists.get_internal_link_hosts()) {
      var link;
      websites = PP_Checklists.normalize_link_hosts(websites);
      if (content) {
        //remove image inside tags so we don't count them as link
        content = content.replace(/<img[^>]*>/g, '');

        //remove element inside <a href></a> to avoid double counting for one link in case of <a href="Link">Link</a>
        // Add spaces around each link to ensure they're separated
        content = content.replace(/<a [^>]*href="([^"']*).*?<\/a>/g, ' $1 ');

        //check for every valid link and return array
        content = content.match(/(https?:\/\/(?:www\.|(?!www))[^\s\.]+\.[^\s]{2,}|www\.[^\s]+\.[^\s]{2,})/gi);

        //loop array and return only valid internal links excluding other images url
        if (content) {
          for (link of content) {
            //skip if link is image
            if (link.match(/\.(jpeg|jpg|gif|png|svg)$/)) continue;
            //skip if link doesn't match any of the site's hosts
            if (!websites.some(function (website) { return link.indexOf(website) >= 0; })) continue;
            //add valid link to array
            links.push(link);
          }
        }
      }

      return links;
    },

    /**
     * Check for external link from content and return result as array
     *
     *  - remove image inside tags so we don't count them as link
     *  - remove element inside <a href></a> to avoid double counting for one link in case of <a href="Link">Link</a>
     *  - check for every valid link and return array
     *  - loop array and return only valid external links excluding other images url
     *
     * @param  {String} content
     * @param  {Array} links
     * @param  {Array|String} websites Host or hosts treated as internal (i.e. excluded from
     *                          the external count). Defaults to the site's
     *                          real hosts, see get_internal_link_hosts().
     *
     * @return {Array}
     */
    extract_external_links: function (content, links = [], websites = PP_Checklists.get_internal_link_hosts()) {
      var link,
        match,
        regex = /<a.*?href=["\']([^"\']+)["\'].*?\>(.*?)\<\/a\>/gi;
      websites = PP_Checklists.normalize_link_hosts(websites);
      if (content) {
        //check for external link and return array excluding other images url
        while ((match = regex.exec(content)) !== null) {
          link = match[1];

          //skip if link is image
          if (link.match(/\.(jpeg|jpg|gif|png|svg)$/)) continue;
          //skip if link points to one of the site's own hosts
          if (websites.some(function (website) { return link.indexOf(website) > 0; })) continue;
          //add valid link to array
          links.push(link);
        }
      }

      return links;
    },

    /**
     * Check for images without alt text from content and return result as array
     *
     * @param  {String} content
     * @param  {Array} missing_alt
     *
     * @return {Array}
     */
    missing_alt_images: function (content, missing_alt = []) {
      var alt,
        regex = /<img[^>]*>/g;

      // Ensure missing_alt is always an array
      if (!Array.isArray(missing_alt)) {
        missing_alt = [];
      }

      if (content) {
        var imgTags = content.match(regex) || [];
        imgTags.forEach(function (imgTag) {
          alt = imgTag.match(/alt="([^"]*)"/);

          if (!alt || !alt[1].replace(/\s/g, '').length) {
            missing_alt.push(imgTag);
          }
        });
      }

      return missing_alt;
    },

    get_image_alt_lengths: function (content) {
      var lengths = [];
      var regex = /<img[^>]+alt=(['"])(.*?)\1[^>]*>/gi;
      var match;

      while ((match = regex.exec(content)) !== null) {
        lengths.push(match[2].trim().length);
      }

      return lengths;
    },

    extract_links_from_content: function (content) {
      let linksIterator = content.matchAll(/(?:<a[^>]+href=['"])([^'"]+)(?:['"][^>]*>)/gi);

      let linkResult = linksIterator.next();
      let linksList = [];

      while (!linkResult.done) {
        linksList.push(linkResult.value[1]);

        linkResult = linksIterator.next();
      }

      return linksList;
    },

    is_valid_link: function (link) {
      if (link.startsWith('#')) {
        return true;
      }

      const linkWithoutFragment = link.split('#')[0];

      return linkWithoutFragment.match(
        /^(?:(#[-a-zA-Z0-9@:%._\+~#=]{0,256})|https?:\/\/(?:www\.)?[-a-zA-Z0-9@:%._\+~#=]{1,256}\.[a-zA-Z0-9-]{2,63}\b(?:[-a-zA-Z0-9()@;:%_\+.~#?&\/\/=!*'(),]*)|tel:\+?[0-9\-]+|mailto:[a-z0-9\-_\.]+@[a-z0-9\-_\.]+?[a-z0-9@\.\?=\s\%,\-&_;*]+)$/i,
      );
    },

    /**
     * Check for links without http(s)
     *
     * @param  {String} content
     * @param  {Array} invalid_links
     *
     * @return {Array}
     */
    validate_links_format: function (content, invalid_links = []) {
      if (!content) {
        return [];
      }

      // Extract links from the href attribute.
      let linksList = PP_Checklists.extract_links_from_content(content);

      for (let i = 0; i < linksList.length; i++) {
        if (!PP_Checklists.is_valid_link(linksList[i])) {
          invalid_links.push(linksList[i]);
        }
      }

      return invalid_links;
    },

    /**
     * Returns true if the Gutenberg editor is active on the page.
     *
     * @returns {boolean}
     */
    is_gutenberg_active: function () {
      let gutenbergActive = false;
      if (
        typeof wp.data !== 'undefined' &&
        typeof wp.data.select('core') !== 'undefined' &&
        typeof wp.data.select('core/edit-post') !== 'undefined' &&
        typeof wp.data.select('core/editor') !== 'undefined'
      ) {
        gutenbergActive = true;
      }

      return gutenbergActive;
    },

    /**
     * Returns editor content.
     *
     * @returns {boolean}
     */
    get_editor_content: function () {
      let data = '';

      try {
        // Gutenberg
        data = PP_Checklists.getEditor().getEditedPostAttribute('content');
      } catch (error) {
        try {
          // TinyMCE
          let ed = tinyMCE.activeEditor;
          if ('mce_fullscreen' == ed.id) {
            tinyMCE.get('content').setContent(
              ed.getContent({
                format: 'raw',
              }),
              {
                format: 'raw',
              },
            );
          }
          tinyMCE.get('content').save();
          data = jQuery('#content').val();
        } catch (error) {
          try {
            // Quick Tags
            data = jQuery('#content').val();
          } catch (error) {}
        }
      }

      // Trim data
      data = data.replace(/^\s+/, '').replace(/\s+$/, '');

      return data;
    },

    /**
     * Add a style tag.
     *
     * @param id
     * @param css
     */
    add_style_tag: function (id, css) {
      var $head = $('head');

      if ($head.find('#' + id).length === 0) {
        var $style = $('<style>');

        $style.attr('type', 'text/css');
        $style.text(css);
        $style.attr('id', id);
        $head.append($style);
      }
    },

    /**
     *
     * @param id
     */
    remove_style_tag: function (id) {
      $('#' + id).remove();
    },

    /**
     * Return the editor
     *
     * @returns {object}
     */
    getEditor: function () {
      return wp.data.select('core/editor');
    },

    /**
     * This function checks whether a post has a featured image or not.
     *
     * - For Gutenberg, it checks the featured_media attribute of the post.
     * - For the Classic Editor, it checks the set-post-thumbnail element.
     * @returns {boolean}
     */
    hasFeaturedImage: function () {
      var has_image = false;

      if (PP_Checklists.is_gutenberg_active()) {
        has_image = PP_Checklists.getEditor().getEditedPostAttribute('featured_media') > 0;
      } else {
        has_image = $('#postimagediv').find('#set-post-thumbnail').find('img').length > 0;
      }

      return has_image;
    },
  };

  // Exposes and initialize the object
  window.PP_Checklists = PP_Checklists;

  if (typeof rankMath !== 'undefined' && typeof YoastSEO !== 'undefined') {
    setTimeout(function () {
      PP_Checklists.init();
    }, 4000);
  } else if (typeof rankMath !== 'undefined') {
    setTimeout(function () {
      PP_Checklists.init();
    }, 3000);
  } else if (typeof YoastSEO !== 'undefined') {
    setTimeout(function () {
      PP_Checklists.init();
    }, 3000);
  } else {
    PP_Checklists.init();
  }

  /*----------  Warning icon in submit button  ----------*/
  // Need this validation for status filter in Pro to work
  if (ppChecklists.show_warning_icon_submit && ppChecklists.status_filter_enabled) {
    $(document).on(PP_Checklists.EVENT_TIC, function (event) {
      var has_unchecked = $('#pp-checklists-req-box').children('.status-no');
      if (has_unchecked.length > 0) {
        $('body').addClass('ppch-show-publishing-warning-icon');
      } else {
        $('body').removeClass('ppch-show-publishing-warning-icon');
      }
    });
  }

  $(document).on(PP_Checklists.EVENT_TIC, function () {
    PP_Checklists.sync_publish_button_a11y();
  });

  /*----------  Disable publish button  ----------*/
  // Disable first save button until requirements are meet when "Include pre-publish checklist" is disabled
  // @TODO Figure out how to get the status of "Include pre-publish checklist" and add it to the if() below
  if (ppChecklists.disable_publish_button) {
    $(window).on('load', function () {
      if (
        PP_Checklists.is_gutenberg_active() &&
        ((PP_Checklists.is_published() !== true && PP_Checklists.is_pending() !== true) ||
          !ppChecklists.disable_published_block_feature)
      ) {
        $(document).on(PP_Checklists.EVENT_TIC, function (event) {
          var has_unchecked_block = $('#pp-checklists-req-box').children('.status-no.pp-checklists-block');
          if (has_unchecked_block.length > 0) {
            PP_Checklists.lock_publishing('ppcPublishButton');
          } else {
            PP_Checklists.unlock_publishing('ppcPublishButton');
          }
        });
      }
    });
  }

  /*----------  Featured Image  ----------*/

  $('[id^="pp-checklists-req-featured_image"]').each(function () {
    var $element = $(this);
    var requirementId = $element.attr('id').replace('pp-checklists-req-', '');

    // Skip if this is featured_image_alt or featured_image_caption
    if (requirementId !== 'featured_image' &&
      (requirementId.indexOf('featured_image_alt') === 0 ||
        requirementId.indexOf('featured_image_caption') === 0)) {
      return;
    }

    // Get config for this specific requirement
    var config = (typeof ppChecklists !== 'undefined' && ppChecklists.requirements[requirementId])
      ? ppChecklists.requirements[requirementId]
      : null;

    if (config) {
      $(document).on(PP_Checklists.EVENT_TIC, function (event) {
        var has_image = PP_Checklists.hasFeaturedImage();
        $element.trigger(PP_Checklists.EVENT_UPDATE_REQUIREMENT_STATE, has_image);
      });
    }
  });

  /*----------  Featured Image Alt  ----------*/
  // Check if the featured image is set or not
  $('[id^="pp-checklists-req-featured_image_alt"]').each(function () {
    var $element = $(this);
    var requirementId = $element.attr('id').replace('pp-checklists-req-', '');

    // Get config for this specific requirement
    var config = (typeof ppChecklists !== 'undefined' && ppChecklists.requirements[requirementId])
      ? ppChecklists.requirements[requirementId]
      : (typeof ppChecklists !== 'undefined' && ppChecklists.requirements['featured_image_alt'])
        ? ppChecklists.requirements['featured_image_alt']
        : null;

    if (config) {
      let loaded = false,
        meta_id = 0,
        meta_alt = '';
      let featured_image_alt = {};
      const updateFeaturedImageAlt = (id, alt) => {
        meta_id = Number(id);
        meta_alt = alt;
        featured_image_alt = { [meta_id]: meta_alt };
        loaded = true;
      };
      if (PP_Checklists.is_gutenberg_active()) {
        wp.data.subscribe(function () {
          if (loaded) return;
          const mediaId = PP_Checklists.getEditor().getEditedPostAttribute('featured_media');
          if (mediaId) {
            const dataMedia = wp.data.select('core').getMedia(mediaId);
            if (typeof dataMedia === 'object' && dataMedia) {
              updateFeaturedImageAlt(mediaId, dataMedia.alt_text);
            }
          }
        });
      } else {
        updateFeaturedImageAlt(
          $('#_thumbnail_id').val(),
          $('#postimagediv').find('#set-post-thumbnail').find('img').attr('alt'),
        );
      }
      $(document).on(PP_Checklists.EVENT_TIC, function (event) {
        if (!loaded) return;
        let has_alt = true,
          has_image = PP_Checklists.hasFeaturedImage();
        if (has_image) {
          has_alt = Boolean(featured_image_alt[meta_id]);
        }

        if ($('#attachment-details-alt-text').length > 0) {
          const callableFunc = function () {
            const current_alt = $('#attachment-details-alt-text').val();
            const previous_alt = featured_image_alt[meta_id] ?? '';
            if (current_alt !== previous_alt) {
              featured_image_alt[meta_id] = current_alt;
            }
          };
          $('#attachment-details-alt-text')
            .ready(function () {
              $('.attachments-wrapper li').each(function () {
                if ($(this).attr('aria-checked') === 'true') {
                  meta_id = Number($(this).attr('data-id'));
                  callableFunc();
                }
              });
            })
            .on('change', callableFunc);
        }
        $element.trigger(PP_Checklists.EVENT_UPDATE_REQUIREMENT_STATE, has_alt);
      });
    }
  });

  /*----------  Featured Image Caption  ----------*/
  // Check if the featured image is set or not
  $('[id^="pp-checklists-req-featured_image_caption"]').each(function () {
    var $element = $(this);
    var requirementId = $element.attr('id').replace('pp-checklists-req-', '');

    // Get config for this specific requirement
    var config = (typeof ppChecklists !== 'undefined' && ppChecklists.requirements[requirementId])
      ? ppChecklists.requirements[requirementId]
      : (typeof ppChecklists !== 'undefined' && ppChecklists.requirements['featured_image_caption'])
        ? ppChecklists.requirements['featured_image_caption']
        : null;

    if (config) {
      let loaded = false,
        meta_id = 0,
        meta_caption = '';
      let featured_image_caption = {};
      const updateFeaturedImageCaption = (id, caption) => {
        meta_id = Number(id);
        meta_caption = caption;
        featured_image_caption = { [meta_id]: meta_caption };
        loaded = true;
      };
      if (PP_Checklists.is_gutenberg_active()) {
        wp.data.subscribe(function () {
          if (loaded) return;
          const mediaId = PP_Checklists.getEditor().getEditedPostAttribute('featured_media');
          if (mediaId) {
            const dataMedia = wp.data.select('core').getMedia(mediaId);
            if (typeof dataMedia === 'object' && dataMedia) {
              let actualCaption = '';
              if (dataMedia.caption) {
                if (typeof dataMedia.caption === 'object' && dataMedia.caption.raw !== undefined) {
                  actualCaption = dataMedia.caption.raw;
                } else if (typeof dataMedia.caption === 'string') {
                  actualCaption = dataMedia.caption;
                }
              }
              updateFeaturedImageCaption(mediaId, actualCaption);
            }
          }
        });
      } else {
        updateFeaturedImageCaption(
          $('#_thumbnail_id').val(),
          $('#postimagediv').find('#set-post-thumbnail').find('img').attr('alt'),
        );
      }
      $(document).on(PP_Checklists.EVENT_TIC, function (event) {
        if (!loaded) return;
        let has_caption = true,
          has_image = PP_Checklists.hasFeaturedImage();
        if (has_image) {
          has_caption = Boolean(featured_image_caption[meta_id]);
        }

        if ($('#attachment-details-caption').length > 0) {
          const callableFunc = function () {
            const current_caption = $('#attachment-details-caption').val();
            const previous_caption = featured_image_caption[meta_id] ?? '';
            if (current_caption !== previous_caption) {
              featured_image_caption[meta_id] = current_caption;
            }
          };
          $('#attachment-details-caption')
            .ready(function () {
              $('.attachments-wrapper li').each(function () {
                if ($(this).attr('aria-checked') === 'true') {
                  meta_id = Number($(this).attr('data-id'));
                  callableFunc();
                }
              });
            })
            .on('change', callableFunc);
        }
        $element.trigger(PP_Checklists.EVENT_UPDATE_REQUIREMENT_STATE, has_caption);
      });
    }
  });

  /*---------- Tags Number  ----------*/

  $('[id^="pp-checklists-req-tags_count"]').each(function () {
    var $element = $(this);
    var requirementId = $element.attr('id').replace('pp-checklists-req-', '');

    // Get config for this specific requirement
    var config = (typeof ppChecklists !== 'undefined' && ppChecklists.requirements[requirementId])
      ? ppChecklists.requirements[requirementId]
      : (typeof ppChecklists !== 'undefined' && ppChecklists.requirements['tags_count'])
        ? ppChecklists.requirements['tags_count']
        : null;

    if (config && config.value) {
      $(document).on(PP_Checklists.EVENT_TIC, function (event) {
        var count = 0,
          min_value = parseInt(config.value[0]),
          max_value = parseInt(config.value[1]);

        /**
         * For Gutenberg
         */
        if (PP_Checklists.is_gutenberg_active()) {
          // @todo: why does Multiple Authors "Remove author from new posts" setting cause this to return null?
          var obj = PP_Checklists.getEditor().getEditedPostAttribute('tags');
        } else {
          /**
           * For the Classic Editor
           */
          var obj = $('#post_tag.tagsdiv ul.tagchecklist').children('li');
        }

        if (typeof obj !== 'undefined') {
          count = obj.length;

          PP_Checklists.update_live_count(
            requirementId,
            PP_Checklists.format_live_count(count, min_value, max_value),
          );

          $element.trigger(
            PP_Checklists.EVENT_UPDATE_REQUIREMENT_STATE,
            PP_Checklists.check_valid_quantity(count, min_value, max_value),
          );
        }
      });
    }
  });

  /*----------  Required Tags  ----------*/

  $('[id^="pp-checklists-req-required_tags"]').each(function () {
    var $element = $(this);
    var requirementId = $element.attr('id').replace('pp-checklists-req-', '');

    // Get config for this specific requirement
    var config = (typeof ppChecklists !== 'undefined' && ppChecklists.requirements[requirementId])
      ? ppChecklists.requirements[requirementId]
      : (typeof ppChecklists !== 'undefined' && ppChecklists.requirements['required_tags'])
        ? ppChecklists.requirements['required_tags']
        : null;

    if (config && config.value) {
      $(document).on(PP_Checklists.EVENT_TIC, function (event) {
        let obj = PP_Checklists.is_gutenberg_active()
          ? PP_Checklists.getEditor().getEditedPostAttribute('tags')
          : $('.tagchecklist li')
            .map((_, el) =>
              $(el)
                .contents()
                .filter((_, node) => node.nodeType === 3)
                .text()
                .trim(),
            )
            .get();

        if (typeof obj !== 'undefined') {
          let required_tags = config.value;
          let label = config.label;
          let hasCustomEditorLabel = !!config.has_editor_label;
          let required_tags_reached =
            required_tags.length > 0
              ? required_tags.filter((value) => {
                if (PP_Checklists.is_gutenberg_active()) return !obj.includes(Number(value.split('__')[0]));
                return !obj.includes(value.split('__')[1]);
              })
              : [];
          let has_required_tags = required_tags_reached.length > 0;

          const labelEl = $element.find('.status-label');
          let final_label_text = label;

          if (!hasCustomEditorLabel) {
            const current_label_text = label.replace(/:.*/, '');
            const required_tags_str = required_tags_reached.map((el) => el.split('__')[1]).join(', ');
            final_label_text =
              required_tags_str.length > 0 ? `${current_label_text}: ${required_tags_str} ` : `${current_label_text} `;
          }

          // Update the label in the ppChecklists object
          if (typeof ppChecklists !== 'undefined' && ppChecklists.requirements[requirementId]) {
            ppChecklists.requirements[requirementId].label = final_label_text;
          }

          $element.trigger(PP_Checklists.EVENT_UPDATE_REQUIREMENT_STATE, !has_required_tags);
          // Need to update the text node directly because the element has a span inside
          labelEl
            .contents()
            .filter(function () {
              return this.nodeType === 3; // Node type 3 is a text node
            })
            .first()
            .each(function () {
              // Modify the text node
              this.nodeValue = final_label_text;
            });
        }
      });
    }
  });

  /*----------  Prohibited Tags  ----------*/

  $('[id^="pp-checklists-req-prohibited_tags"]').each(function () {
    var $element = $(this);
    var requirementId = $element.attr('id').replace('pp-checklists-req-', '');

    // Get config for this specific requirement
    var config = (typeof ppChecklists !== 'undefined' && ppChecklists.requirements[requirementId])
      ? ppChecklists.requirements[requirementId]
      : (typeof ppChecklists !== 'undefined' && ppChecklists.requirements['prohibited_tags'])
        ? ppChecklists.requirements['prohibited_tags']
        : null;

    if (config && config.value) {
      $(document).on(PP_Checklists.EVENT_TIC, function (event) {
        let obj = PP_Checklists.is_gutenberg_active()
          ? PP_Checklists.getEditor().getEditedPostAttribute('tags')
          : $('.tagchecklist li')
            .map((_, el) =>
              $(el)
                .contents()
                .filter((_, node) => node.nodeType === 3)
                .text()
                .trim(),
            )
            .get();

        if (typeof obj !== 'undefined') {
          let prohibited_tags = config.value;
          let label = config.label;
          let hasCustomEditorLabel = !!config.has_editor_label;
          let prohibited_tags_reached =
            prohibited_tags.length > 0
              ? prohibited_tags.filter((value) => {
                if (PP_Checklists.is_gutenberg_active()) return obj.includes(Number(value.split('__')[0]));
                return obj.includes(value.split('__')[1]);
              })
              : [];
          let has_prohibited_tags = prohibited_tags_reached.length > 0;

          const labelEl = $element.find('.status-label');
          let final_label_text = label;

          if (!hasCustomEditorLabel) {
            const current_label_text = label.replace(/:.*/, '');
            const prohibited_tags_str = prohibited_tags.map((el) => el.split('__')[1]).join(', ');
            final_label_text =
              prohibited_tags_str.length > 0 ? `${current_label_text}: ${prohibited_tags_str} ` : `${current_label_text} `;
          }

          // Update the label in the ppChecklists object
          if (typeof ppChecklists !== 'undefined' && ppChecklists.requirements[requirementId]) {
            ppChecklists.requirements[requirementId].label = final_label_text;
          }

          $element.trigger(PP_Checklists.EVENT_UPDATE_REQUIREMENT_STATE, !has_prohibited_tags);
          // Need to update the text node directly because the element has a span inside
          labelEl
            .contents()
            .filter(function () {
              return this.nodeType === 3; // Node type 3 is a text node
            })
            .first()
            .each(function () {
              // Modify the text node
              this.nodeValue = final_label_text;
            });
        }
      });
    }
  });

  /*----------  Categories Number  ----------*/

  $('[id^="pp-checklists-req-categories_count"]').each(function () {
    var $element = $(this);
    var requirementId = $element.attr('id').replace('pp-checklists-req-', '');

    // Get config for this specific requirement
    var config = (typeof ppChecklists !== 'undefined' && ppChecklists.requirements[requirementId])
      ? ppChecklists.requirements[requirementId]
      : (typeof ppChecklists !== 'undefined' && ppChecklists.requirements['categories_count'])
        ? ppChecklists.requirements['categories_count']
        : null;

    if (config && config.value) {
      $(document).on(PP_Checklists.EVENT_TIC, function (event) {
        var count = 0,
          min_value = parseInt(config.value[0]),
          max_value = parseInt(config.value[1]);

        if (PP_Checklists.is_gutenberg_active()) {
          // @todo: why does Multiple Authors "Remove author from new posts" setting cause this to return null?
          var obj = PP_Checklists.getEditor().getEditedPostAttribute('categories');
        } else {
          var obj = $('#categorychecklist input:checked:not(.rank-math-make-primary)');
        }

        if (typeof obj !== 'undefined') {
          count = obj.length;

          PP_Checklists.update_live_count(
            requirementId,
            PP_Checklists.format_live_count(count, min_value, max_value),
          );

          $element.trigger(
            PP_Checklists.EVENT_UPDATE_REQUIREMENT_STATE,
            PP_Checklists.check_valid_quantity(count, min_value, max_value),
          );
        }
      });
    }
  });

  /*----------  Required Categories  ----------*/

  $('[id^="pp-checklists-req-required_categories"]').each(function () {
    var $element = $(this);
    var requirementId = $element.attr('id').replace('pp-checklists-req-', '');

    // Get config for this specific requirement (try specific first, then fallback to original)
    var config = (typeof ppChecklists !== 'undefined' && ppChecklists.requirements[requirementId])
      ? ppChecklists.requirements[requirementId]
      : (typeof ppChecklists !== 'undefined' && ppChecklists.requirements['required_categories'])
        ? ppChecklists.requirements['required_categories']
        : null;

    if (config && config.value) {
      $(document).on(PP_Checklists.EVENT_TIC, function (event) {
        let obj = PP_Checklists.is_gutenberg_active()
          ? PP_Checklists.getEditor().getEditedPostAttribute('categories')
          : $('#categorychecklist input:checked')
            .map((_, chkEl) => Number($(chkEl).val()))
            .get();

        if (typeof obj !== 'undefined') {
          let required_categories = config.value;
          let label = config.label;
          let hasCustomEditorLabel = !!config.has_editor_label;
          let required_categories_reached =
            required_categories.length > 0
              ? required_categories.filter((value) => !obj.includes(Number(value.split('__')[0])))
              : [];
          let has_required_categories = required_categories_reached.length > 0;

          const labelEl = $element.find('.status-label');
          let final_label_text = label;

          if (!hasCustomEditorLabel) {
            const current_label_text = label.replace(/:.*/, '');
            const required_categories_str = required_categories_reached.map((el) => el.split('__')[1]).join(', ');
            final_label_text =
              required_categories_str.length > 0
                ? `${current_label_text}: ${required_categories_str} `
                : `${current_label_text} `;
          }

          // Update the label in the ppChecklists object
          if (typeof ppChecklists !== 'undefined' && ppChecklists.requirements[requirementId]) {
            ppChecklists.requirements[requirementId].label = final_label_text;
          }

          $element.trigger(PP_Checklists.EVENT_UPDATE_REQUIREMENT_STATE, !has_required_categories);

          // Need to update the text node directly because the element has a span inside
          labelEl
            .contents()
            .filter(function () {
              return this.nodeType === 3; // Node type 3 is a text node
            })
            .first()
            .each(function () {
              // Modify the text node
              this.nodeValue = final_label_text;
            });
        }
      });
    }
  });

  /*----------  Prohibited Categories  ----------*/

  $('[id^="pp-checklists-req-prohibited_categories"]').each(function () {
    var $element = $(this);
    var requirementId = $element.attr('id').replace('pp-checklists-req-', '');

    // Get config for this specific requirement (try specific first, then fallback to original)
    var config = (typeof ppChecklists !== 'undefined' && ppChecklists.requirements[requirementId])
      ? ppChecklists.requirements[requirementId]
      : (typeof ppChecklists !== 'undefined' && ppChecklists.requirements['prohibited_categories'])
        ? ppChecklists.requirements['prohibited_categories']
        : null;

    if (config && config.value) {
      $(document).on(PP_Checklists.EVENT_TIC, function (event) {
        let obj = PP_Checklists.is_gutenberg_active()
          ? PP_Checklists.getEditor().getEditedPostAttribute('categories')
          : $('#categorychecklist input:checked')
            .map((_, chkEl) => Number($(chkEl).val()))
            .get();

        if (typeof obj !== 'undefined') {
          let prohibited_categories = config.value;
          let label = config.label;
          let hasCustomEditorLabel = !!config.has_editor_label;
          let prohibited_categories_reached =
            prohibited_categories.length > 0
              ? prohibited_categories.filter((value) => obj.includes(Number(value.split('__')[0])))
              : [];
          let has_prohibited_categories = prohibited_categories_reached.length > 0;

          const labelEl = $element.find('.status-label');
          let final_label_text = label;

          if (!hasCustomEditorLabel) {
            const current_label_text = label.replace(/:.*/, '');
            const prohibited_categories_str = prohibited_categories.map((el) => el.split('__')[1]).join(', ');
            final_label_text =
              prohibited_categories_str.length > 0
                ? `${current_label_text}: ${prohibited_categories_str} `
                : `${current_label_text} `;
          }

          // Update the label in the ppChecklists object
          if (typeof ppChecklists !== 'undefined' && ppChecklists.requirements[requirementId]) {
            ppChecklists.requirements[requirementId].label = final_label_text;
          }

          $element.trigger(PP_Checklists.EVENT_UPDATE_REQUIREMENT_STATE, !has_prohibited_categories);

          // Need to update the text node directly because the element has a span inside
          labelEl
            .contents()
            .filter(function () {
              return this.nodeType === 3; // Node type 3 is a text node
            })
            .first()
            .each(function () {
              // Modify the text node
              this.nodeValue = final_label_text;
            });
        }
      });
    }
  });

  // ACF Taxonomy fields with "Save Terms" on call wp_set_object_terms on acf/save_post,
  // after WordPress saves tax_input, so the ACF selection replaces the core meta box terms.
  function getAcfTaxonomyTermIds(taxonomy) {
    var $fields = $('.acf-taxonomy-field[data-save="1"]').filter(function () {
      return $(this).data('taxonomy') === taxonomy && $(this).closest('.acf-clone').length === 0;
    });
    if ($fields.length === 0) {
      return null;
    }
    var ids = [];
    $fields
      .find('select option:selected, input[type="checkbox"]:checked, input[type="radio"]:checked')
      .each(function () {
        var value = String($(this).val() || '');
        if (value !== '' && ids.indexOf(value) === -1) {
          ids.push(value);
        }
      });
    return ids;
  }

  /*----------  Hierarchical Taxonomies Number  ----------*/
  var $hierarchicalTaxElems = $('[data-type^="taxonomy_counter_hierarchical_"]');
  if ($hierarchicalTaxElems.length > 0) {
    var lastHierCounts = {};

    function updateHierarchicalTaxonomies() {
      $hierarchicalTaxElems.each(function () {
        var $element = $(this);
        var requirementId = $element.attr('id').replace('pp-checklists-req-', '');
        var taxonomy = $element.data('type').replace('taxonomy_counter_hierarchical_', '');
        var restBase = $element.data('extra');
        var baseConfigName = taxonomy + '_count';
        var config = (typeof ppChecklists !== 'undefined' && ppChecklists.requirements[requirementId])
          ? ppChecklists.requirements[requirementId]
          : (typeof ppChecklists !== 'undefined' && ppChecklists.requirements[baseConfigName])
            ? ppChecklists.requirements[baseConfigName]
            : null;
        if (!config || !config.value) {
          return;
        }
        var min = parseInt(config.value[0]);
        var max = parseInt(config.value[1]);

        var obj = getAcfTaxonomyTermIds(taxonomy);
        if (obj === null && PP_Checklists.is_gutenberg_active()) {
          var attr = (restBase && restBase !== '' && restBase !== 'false') ? restBase : taxonomy;
          obj = PP_Checklists.getEditor().getEditedPostAttribute(attr) || [];
        } else if (obj === null) {
          obj = $('#' + taxonomy + 'checklist input:checked');
        }
        if (typeof obj === 'undefined') {
          return;
        }
        var count = obj.length;
        if (lastHierCounts[requirementId] === count) {
          return;
        }
        PP_Checklists.update_live_count(requirementId, PP_Checklists.format_live_count(count, min, max));
        $element.trigger(
          PP_Checklists.EVENT_UPDATE_REQUIREMENT_STATE,
          PP_Checklists.check_valid_quantity(count, min, max),
        );
        lastHierCounts[requirementId] = count;
      });
    }

    $(document).on(PP_Checklists.EVENT_TIC, updateHierarchicalTaxonomies);
    updateHierarchicalTaxonomies();
  }

  /*----------  Non-hierarchical Taxonomies Number  ----------*/
  var $nonHierTaxElems = $('[data-type^="taxonomy_counter_non_hierarchical_"]');
  if ($nonHierTaxElems.length > 0) {
    var lastNonHierCounts = {};

    function updateNonHierarchicalTaxonomies() {
      $nonHierTaxElems.each(function () {
        var $element = $(this);
        var requirementId = $element.attr('id').replace('pp-checklists-req-', '');
        var taxonomy = $element.data('type').replace('taxonomy_counter_non_hierarchical_', '');
        var baseConfigName = taxonomy + '_count';
        var config = (typeof ppChecklists !== 'undefined' && ppChecklists.requirements[requirementId])
          ? ppChecklists.requirements[requirementId]
          : (typeof ppChecklists !== 'undefined' && ppChecklists.requirements[baseConfigName])
            ? ppChecklists.requirements[baseConfigName]
            : null;
        if (!config || !config.value) {
          return;
        }
        var min = parseInt(config.value[0]);
        var max = parseInt(config.value[1]);

        var obj = getAcfTaxonomyTermIds(taxonomy);
        if (obj === null && PP_Checklists.is_gutenberg_active()) {
          obj = PP_Checklists.getEditor().getEditedPostAttribute(taxonomy) || [];
        } else if (obj === null) {
          obj = $('#' + taxonomy + ' .tagchecklist').children('li');
        }
        if (typeof obj === 'undefined') {
          return;
        }
        var count = obj.length;
        if (lastNonHierCounts[requirementId] === count) {
          return;
        }
        PP_Checklists.update_live_count(requirementId, PP_Checklists.format_live_count(count, min, max));
        $element.trigger(
          PP_Checklists.EVENT_UPDATE_REQUIREMENT_STATE,
          PP_Checklists.check_valid_quantity(count, min, max),
        );
        lastNonHierCounts[requirementId] = count;
      });
    }

    $(document).on(PP_Checklists.EVENT_TIC, updateNonHierarchicalTaxonomies);
    updateNonHierarchicalTaxonomies();
  }

  /*----------  Filled in Excerpt  ----------*/

  $('[id^="pp-checklists-req-filled_excerpt"]').each(function () {
    var $element = $(this);
    var requirementId = $element.attr('id').replace('pp-checklists-req-', '');

    // Retrieve specific requirement config or default fallback
    var config = (typeof ppChecklists !== 'undefined' && ppChecklists.requirements[requirementId])
      ? ppChecklists.requirements[requirementId]
      : (typeof ppChecklists !== 'undefined' && ppChecklists.requirements['filled_excerpt'])
        ? ppChecklists.requirements['filled_excerpt']
        : null;

    if (!config || !config.value) {
      return; // No config, skip this element
    }

    $(document).on(PP_Checklists.EVENT_TIC, function () {
      var text = '';

      if (PP_Checklists.is_gutenberg_active()) {
        // Editor might return null if certain plugins manipulate post data
        text = PP_Checklists.getEditor().getEditedPostAttribute('excerpt') || '';
      } else {
        // Classic editor textarea
        if ($('#excerpt').length === 0) {
          return;
        }
        text = $('#excerpt').val();
      }

      var count = typeof text !== 'undefined' ? text.length : 0;
      var min = parseInt(config.value[0]);
      var max = parseInt(config.value[1]);

      PP_Checklists.update_live_count(requirementId, PP_Checklists.format_live_count(count, min, max));

      $element.trigger(
        PP_Checklists.EVENT_UPDATE_REQUIREMENT_STATE,
        PP_Checklists.check_valid_quantity(count, min, max),
      );
    });
  });

  /*----------  Title Count  ----------*/

  $('[id^="pp-checklists-req-title_count"]').each(function () {
    var $element = $(this);
    var requirementId = $element.attr('id').replace('pp-checklists-req-', '');

    // Get config for this specific requirement (try specific first, then fallback to original)
    var config = (typeof ppChecklists !== 'undefined' && ppChecklists.requirements[requirementId])
      ? ppChecklists.requirements[requirementId]
      : (typeof ppChecklists !== 'undefined' && ppChecklists.requirements['title_count'])
        ? ppChecklists.requirements['title_count']
        : null;

    if (config && config.value) {
      $(document).on(PP_Checklists.EVENT_TIC, function (event) {
        var count = 0,
          obj = null,
          min_value = parseInt(config.value[0]),
          max_value = parseInt(config.value[1]);

        if (PP_Checklists.is_gutenberg_active()) {
          // @todo: why does Multiple Authors "Remove author from new posts" setting cause this to return null?
          obj = wp.htmlEntities.decodeEntities(PP_Checklists.getEditor().getEditedPostAttribute('title'));
        } else {
          if ($('#title').length === 0) {
            return;
          }

          obj = $('#title').val();
        }

        if (typeof obj !== 'undefined') {
          count = obj.length;

          PP_Checklists.update_live_count(
            requirementId,
            PP_Checklists.format_live_count(count, min_value, max_value),
          );

          $element.trigger(
            PP_Checklists.EVENT_UPDATE_REQUIREMENT_STATE,
            PP_Checklists.check_valid_quantity(count, min_value, max_value),
          );
        }
      });
    }
  });

  /*----------  Word Count ----------*/
  var lastCount = null;
  var $wordCountElements = $('[id^="pp-checklists-req-words_count"]');

  if (PP_Checklists.is_gutenberg_active()) {
    /**
     * For Gutenberg
     */
    if ($wordCountElements.length > 0) {
      wp.data.subscribe(function () {
        // @todo: why does Multiple Authors "Remove author from new posts" setting cause this to return null?
        var content = PP_Checklists.getEditor().getEditedPostAttribute('content');

        if (typeof content === 'undefined') {
          return;
        }

        var count = wp.utils.WordCounter.prototype.count(content);

        if (lastCount === count) {
          return;
        }

        $wordCountElements.each(function () {
          var $element = $(this);
          var requirementId = $element.attr('id').replace('pp-checklists-req-', '');

          // Get config for this specific requirement (try specific first, then fallback to original)
          var config = (typeof ppChecklists !== 'undefined' && ppChecklists.requirements[requirementId])
            ? ppChecklists.requirements[requirementId]
            : (typeof ppChecklists !== 'undefined' && ppChecklists.requirements['words_count'])
              ? ppChecklists.requirements['words_count']
              : null;

          if (config && config.value) {
            var min = parseInt(config.value[0]),
              max = parseInt(config.value[1]);

            PP_Checklists.update_live_count(requirementId, PP_Checklists.format_live_count(count, min, max));

            $element.trigger(
              PP_Checklists.EVENT_UPDATE_REQUIREMENT_STATE,
              PP_Checklists.check_valid_quantity(count, min, max),
            );
          }
        });

        lastCount = count;
      });
    }
  } else {
    /**
     * For the Classic Editor
     */
    var $content = $('#content');
    var lastCount = null;
    var editor;

    /**
     * Get the words count from TinyMCE and update the status of the requirement
     */
    function update() {
      var text, count;

      if ($wordCountElements.length === 0) {
        return;
      }

      if (typeof editor == 'undefined' || !editor || editor.isHidden()) {
        // For the text tab.
        text = $content.val();
      } else {
        // For the editor tab.
        text = editor.getContent({ format: 'raw' });
      }

      count = counter.count(text);

      if (lastCount === count) {
        return;
      }

      $wordCountElements.each(function () {
        var $element = $(this);
        var requirementId = $element.attr('id').replace('pp-checklists-req-', '');

        // Get config for this specific requirement (try specific first, then fallback to original)
        var config = (typeof ppChecklists !== 'undefined' && ppChecklists.requirements[requirementId])
          ? ppChecklists.requirements[requirementId]
          : (typeof ppChecklists !== 'undefined' && ppChecklists.requirements['words_count'])
            ? ppChecklists.requirements['words_count']
            : null;

        if (config && config.value) {
          var min = parseInt(config.value[0]),
            max = parseInt(config.value[1]);

          PP_Checklists.update_live_count(requirementId, PP_Checklists.format_live_count(count, min, max));

          $element.trigger(
            PP_Checklists.EVENT_UPDATE_REQUIREMENT_STATE,
            PP_Checklists.check_valid_quantity(count, min, max),
          );
        }
      });

      lastCount = count;
    }

    // For the editor.
    $(document).on(PP_Checklists.EVENT_TINYMCE_LOADED, function (event, tinymce) {
      editor = tinymce.editors['content'];

      if (typeof editor !== 'undefined') {
        editor.onInit.add(function () {
          /**
           * Bind the words count update triggers.
           *
           * When a node change in the main TinyMCE editor has been triggered.
           * When a key has been released in the plain text content editor.
           */

          if (editor.id !== 'content') {
            return;
          }

          editor.on('nodechange keyup', _.debounce(update, 500));
        });
      }
    });

    $content.on('input keyup', _.debounce(update, 500));
    update();
  }

  /*----------  Internal Links ----------*/
  var lastInternalCount = null;
  var $internalLinksElements = $('[id^="pp-checklists-req-internal_links"]');

  if (PP_Checklists.is_gutenberg_active()) {
    /**
     * For Gutenberg
     */
    if ($internalLinksElements.length > 0) {
      wp.data.subscribe(function () {
        setTimeout(function () {
          var content = PP_Checklists.getEditor().getEditedPostAttribute('content');

          if (typeof content == 'undefined') {
            return;
          }

          var count = PP_Checklists.extract_internal_links(content).length;

          if (lastInternalCount == count) {
            return;
          }

          $internalLinksElements.each(function () {
            var $element = $(this);
            var requirementId = $element.attr('id').replace('pp-checklists-req-', '');

            // Get config for this specific requirement (try specific first, then fallback to original)
            var config = (typeof ppChecklists !== 'undefined' && ppChecklists.requirements[requirementId])
              ? ppChecklists.requirements[requirementId]
              : (typeof ppChecklists !== 'undefined' && ppChecklists.requirements['internal_links'])
                ? ppChecklists.requirements['internal_links']
                : null;

            if (config && config.value) {
              var min = parseInt(config.value[0]),
                max = parseInt(config.value[1]);

              PP_Checklists.update_live_count(requirementId, PP_Checklists.format_live_count(count, min, max));

              $element.trigger(
                PP_Checklists.EVENT_UPDATE_REQUIREMENT_STATE,
                PP_Checklists.check_valid_quantity(count, min, max),
              );
            }
          });

          lastInternalCount = count;
        }, 100);
      });
    }
  } else {
    /**
     * For the Classic Editor
     */
    var $content = $('#content');
    var lastInternalCount;
    var editor;
    var boundEditor;
    var waitingEditor;
    var initialRefreshPending = true;

    /**
     * Get the words count from TinyMCE and update the status of the requirement
     */
    function update(force) {
      var text, count;

      if ($internalLinksElements.length === 0) {
        return;
      }

      if (typeof editor == 'undefined' || !editor || editor.isHidden()) {
        // For the text tab.
        text = $content.val();
      } else {
        // For the editor tab.
        text = editor.getContent({ format: 'raw' });
      }

      count = PP_Checklists.extract_internal_links(text).length;

      if (!force && lastInternalCount === count) {
        return;
      }

      $internalLinksElements.each(function () {
        var $element = $(this);
        var requirementId = $element.attr('id').replace('pp-checklists-req-', '');

        // Get config for this specific requirement (try specific first, then fallback to original)
        var config = (typeof ppChecklists !== 'undefined' && ppChecklists.requirements[requirementId])
          ? ppChecklists.requirements[requirementId]
          : (typeof ppChecklists !== 'undefined' && ppChecklists.requirements['internal_links'])
            ? ppChecklists.requirements['internal_links']
            : null;

        if (config && config.value) {
          var min = parseInt(config.value[0]),
            max = parseInt(config.value[1]);

          PP_Checklists.update_live_count(requirementId, PP_Checklists.format_live_count(count, min, max));

          $element.trigger(
            PP_Checklists.EVENT_UPDATE_REQUIREMENT_STATE,
            PP_Checklists.check_valid_quantity(count, min, max),
          );
        }
      });

      lastInternalCount = count;
    }

    /**
     * Bind TinyMCE updates once and refresh the requirement when the editor is
     * ready. The tinymce_loaded event can be fired before or after TinyMCE has
     * initialized the editor, so handle both lifecycle states.
     *
     * @param {Object} editorInstance TinyMCE content editor.
     * @return {void}
     */
    function bindEditor(editorInstance) {
      if (!editorInstance || editorInstance.id !== 'content') {
        return;
      }

      editor = editorInstance;

      if (editor === boundEditor) {
        update(true);
        return;
      }

      boundEditor = editor;
      waitingEditor = null;

      if (typeof editor.on !== 'function') {
        update(true);
        return;
      }

      editor.on('nodechange keyup', _.debounce(function () {
        update();
      }, 500));
      update(true);
    }

    /**
     * Wait for TinyMCE's init event when the editor is not ready yet.
     *
     * @param {Object} editorInstance TinyMCE content editor.
     * @return {void}
     */
    function waitForEditor(editorInstance) {
      if (!editorInstance || editorInstance.id !== 'content') {
        return;
      }

      if (editorInstance.initialized) {
        bindEditor(editorInstance);
        return;
      }

      if (editorInstance === waitingEditor) {
        return;
      }

      if (editorInstance.onInit && typeof editorInstance.onInit.add === 'function') {
        waitingEditor = editorInstance;
        editorInstance.onInit.add(function () {
          bindEditor(editorInstance);
        });
      } else if (typeof editorInstance.on === 'function') {
        waitingEditor = editorInstance;
        editorInstance.on('init', function () {
          bindEditor(editorInstance);
        });
      }
    }

    // For the editor.
    $(document).on(PP_Checklists.EVENT_TINYMCE_LOADED, function (event, tinymce) {
      if (tinymce && tinymce.editors) {
        waitForEditor(tinymce.editors['content']);
      }
    });

    // PP_Checklists.init() can be delayed by SEO plugins. Refresh once on the
    // first tick after initialization so an eager editor update cannot be
    // lost before the requirement-state event handler is registered.
    $(document).on(PP_Checklists.EVENT_TIC, function () {
      if (initialRefreshPending) {
        initialRefreshPending = false;
        update(true);
      }
    });

    $content.on('input keyup', _.debounce(function () {
      update();
    }, 500));
    update();
  }

  /*----------  External Links ----------*/
  var lastExternalCount = null;
  var $externalLinksElements = $('[id^="pp-checklists-req-external_links"]');

  if (PP_Checklists.is_gutenberg_active()) {
    /**
     * For Gutenberg
     */
    if ($externalLinksElements.length > 0) {
      wp.data.subscribe(function () {
        setTimeout(function () {
          var content = PP_Checklists.getEditor().getEditedPostAttribute('content');

          if (typeof content == 'undefined') {
            return;
          }

          var count = PP_Checklists.extract_external_links(content).length;

          if (lastExternalCount == count) {
            return;
          }

          $externalLinksElements.each(function () {
            var $element = $(this);
            var requirementId = $element.attr('id').replace('pp-checklists-req-', '');

            // Get config for this specific requirement (try specific first, then fallback to original)
            var config = (typeof ppChecklists !== 'undefined' && ppChecklists.requirements[requirementId])
              ? ppChecklists.requirements[requirementId]
              : (typeof ppChecklists !== 'undefined' && ppChecklists.requirements['external_links'])
                ? ppChecklists.requirements['external_links']
                : null;

            if (config && config.value) {
              var min = parseInt(config.value[0]),
                max = parseInt(config.value[1]);

              PP_Checklists.update_live_count(requirementId, PP_Checklists.format_live_count(count, min, max));

              $element.trigger(
                PP_Checklists.EVENT_UPDATE_REQUIREMENT_STATE,
                PP_Checklists.check_valid_quantity(count, min, max),
              );
            }
          });

          lastExternalCount = count;
        }, 150);
      });
    }
  } else {
    /**
     * For the Classic Editor
     */
    var $content = $('#content');
    var lastExternalCount = null;
    var editor;

    /**
     * Get the words count from TinyMCE and update the status of the requirement
     */
    function update() {
      var text, count;

      if ($externalLinksElements.length === 0) {
        return;
      }

      if (typeof editor == 'undefined' || !editor || editor.isHidden()) {
        // For the text tab.
        text = $content.val();
      } else {
        // For the editor tab.
        text = editor.getContent({ format: 'raw' });
      }

      count = PP_Checklists.extract_external_links(text).length;

      if (lastExternalCount === count) {
        return;
      }

      $externalLinksElements.each(function () {
        var $element = $(this);
        var requirementId = $element.attr('id').replace('pp-checklists-req-', '');

        // Get config for this specific requirement (try specific first, then fallback to original)
        var config = (typeof ppChecklists !== 'undefined' && ppChecklists.requirements[requirementId])
          ? ppChecklists.requirements[requirementId]
          : (typeof ppChecklists !== 'undefined' && ppChecklists.requirements['external_links'])
            ? ppChecklists.requirements['external_links']
            : null;

        if (config && config.value) {
          var min = parseInt(config.value[0]),
            max = parseInt(config.value[1]);

          PP_Checklists.update_live_count(requirementId, PP_Checklists.format_live_count(count, min, max));

          $element.trigger(
            PP_Checklists.EVENT_UPDATE_REQUIREMENT_STATE,
            PP_Checklists.check_valid_quantity(count, min, max),
          );
        }
      });

      lastExternalCount = count;
    }

    // For the editor.
    $(document).on(PP_Checklists.EVENT_TINYMCE_LOADED, function (event, tinymce) {
      editor = tinymce.editors['content'];

      if (typeof editor !== 'undefined') {
        editor.onInit.add(function () {
          /**
           * Bind the words count update triggers.
           *
           * When a node change in the main TinyMCE editor has been triggered.
           * When a key has been released in the plain text content editor.
           */

          if (editor.id !== 'content') {
            return;
          }

          editor.on('nodechange keyup', _.debounce(update, 500));
        });
      }
    });

    $content.on('input keyup', _.debounce(update, 500));
    update();
  }

  /*----------  Image alt ----------*/
  var $imageAltElements = $('[id^="pp-checklists-req-image_alt"]');

  if (PP_Checklists.is_gutenberg_active()) {
    /**
     * For Gutenberg
     */
    if ($imageAltElements.length > 0) {
      let lastMissingCounts = {};

      wp.data.subscribe(function () {
        var content = PP_Checklists.getEditor().getEditedPostAttribute('content');

        if (typeof content == 'undefined') {
          return;
        }

        $imageAltElements.each(function () {
          var $element = $(this);
          var requirementId = $element.attr('id').replace('pp-checklists-req-', '');

          // Get config for this specific requirement (try specific first, then fallback to original)
          var config = (typeof ppChecklists !== 'undefined' && ppChecklists.requirements[requirementId])
            ? ppChecklists.requirements[requirementId]
            : (typeof ppChecklists !== 'undefined' && ppChecklists.requirements['image_alt'])
              ? ppChecklists.requirements['image_alt']
              : null;

          // Get missing alt images for this specific requirement
          var missingAltImages = PP_Checklists.missing_alt_images(content, config);
          var currentCount = missingAltImages.length;
          var no_missing_alt = currentCount === 0;

          // If nothing changed for this requirement, bail early
          if (currentCount === lastMissingCounts[requirementId]) {
            return;
          }

          lastMissingCounts[requirementId] = currentCount;

          $element.trigger(PP_Checklists.EVENT_UPDATE_REQUIREMENT_STATE, no_missing_alt);
        });
      });
    }
  } else {
    /**
     * For the Classic Editor
     */
    var $content = $('#content');
    var editor;
    var lastMissingCounts = {};

    /**
     * Get the words count from TinyMCE and update the status of the requirement
     */
    function update() {
      if ($imageAltElements.length === 0) {
        return;
      }

      var text;
      if (typeof editor == 'undefined' || !editor || editor.isHidden()) {
        // For the text tab.
        text = $content.val();
      } else {
        // For the editor tab.
        text = editor.getContent({ format: 'raw' });
      }

      $imageAltElements.each(function () {
        var $element = $(this);
        var requirementId = $element.attr('id').replace('pp-checklists-req-', '');

        // Get config for this specific requirement (try specific first, then fallback to original)
        var config = (typeof ppChecklists !== 'undefined' && ppChecklists.requirements[requirementId])
          ? ppChecklists.requirements[requirementId]
          : (typeof ppChecklists !== 'undefined' && ppChecklists.requirements['image_alt'])
            ? ppChecklists.requirements['image_alt']
            : null;

        var missingAltImages = PP_Checklists.missing_alt_images(text, config);
        var currentCount = missingAltImages.length;

        // If nothing changed for this requirement, bail early
        if (currentCount === lastMissingCounts[requirementId]) {
          return;
        }

        lastMissingCounts[requirementId] = currentCount;
        var no_missing_alt = currentCount === 0;

        $element.trigger(PP_Checklists.EVENT_UPDATE_REQUIREMENT_STATE, no_missing_alt);
      });
    }

    // For the editor.
    $(document).on(PP_Checklists.EVENT_TINYMCE_LOADED, function (event, tinymce) {
      editor = tinymce.editors['content'];

      if (typeof editor !== 'undefined') {
        editor.onInit.add(function () {
          /**
           * Bind the words count update triggers.
           *
           * When a node change in the main TinyMCE editor has been triggered.
           * When a key has been released in the plain text content editor.
           */

          if (editor.id !== 'content') {
            return;
          }

          editor.on('nodechange keyup', _.debounce(update, 500));
        });
      }
    });

    $content.on('input keyup change', _.debounce(update, 500));
    update();
  }

  /*----------  Validate Links ----------*/
  // Support multiple validate_links requirements (e.g. post-type-specific)
  var $validateLinksElements = $('[id^="pp-checklists-req-validate_links"]');

  if (PP_Checklists.is_gutenberg_active()) {
    /**
     * For Gutenberg
     */
    if ($validateLinksElements.length > 0) {
      let lastInvalidCount = 0;

      wp.data.subscribe(function () {
        var content = PP_Checklists.getEditor().getEditedPostAttribute('content');

        if (typeof content === 'undefined') {
          return;
        }

        // Detect invalid links in post content.
        var invalidLinks = PP_Checklists.validate_links_format(content);
        var currentCount = invalidLinks.length;
        const warningText = $validateLinksElements.first().text().trim();

        // If nothing changed, bail early.
        if (currentCount === lastInvalidCount) {
          return;
        }

        var no_invalid_link = currentCount === 0;

        // Trigger requirement state update for each registered element.
        $validateLinksElements.each(function () {
          var $element = $(this);
          $element.trigger(
            PP_Checklists.EVENT_UPDATE_REQUIREMENT_STATE,
            no_invalid_link,
          );
        });

        lastInvalidCount = currentCount;
      });
    }
  } else {
    /**
     * For the Classic Editor
     */
    var $content = $('#content');
    var editor;
    var lastInvalidCount = 0;

    function update() {
      if ($validateLinksElements.length === 0) {
        return;
      }

      var text;
      if (typeof editor === 'undefined' || !editor || editor.isHidden()) {
        // For the text tab.
        text = $content.val();
      } else {
        // For the editor tab.
        text = editor.getContent({ format: 'raw' });
      }

      var currentCount = PP_Checklists.validate_links_format(text).length;

      // Bail early if nothing changed.
      if (currentCount === lastInvalidCount) {
        return;
      }

      var no_invalid_link = currentCount === 0;

      $validateLinksElements.each(function () {
        var $element = $(this);
        $element.trigger(
          PP_Checklists.EVENT_UPDATE_REQUIREMENT_STATE,
          no_invalid_link,
        );
      });

      lastInvalidCount = currentCount;
    }

    // Hooks for TinyMCE events.
    $(document).on(PP_Checklists.EVENT_TINYMCE_LOADED, function (event, tinymce) {
      editor = tinymce.editors['content'];

      if (typeof editor !== 'undefined') {
        editor.onInit.add(function () {
          if (editor.id !== 'content') {
            return;
          }
          editor.on('nodechange keyup', _.debounce(update, 500));
        });
      }
    });

    $content.on('input keyup change', _.debounce(update, 500));
    update();
  }

  /*----------  Image Alt Count ----------*/
  // Support multiple image_alt_count requirements dynamically
  var $imageAltCountElements = $('[id^="pp-checklists-req-image_alt_count"]');

  if (PP_Checklists.is_gutenberg_active()) {
    /**
     * For Gutenberg
     */
    if ($imageAltCountElements.length > 0) {
      let lastSignature = '';

      wp.data.subscribe(function () {
        var content = PP_Checklists.getEditor().getEditedPostAttribute('content');
        if (typeof content === 'undefined') {
          return;
        }

        // Obtain all image alt lengths in current content
        var altLengths = PP_Checklists.get_image_alt_lengths(content);
        var signature = altLengths.join(',');
        var shouldUpdateRequirement = signature !== lastSignature;

        // Loop over each checklist element to evaluate with its own config
        $imageAltCountElements.each(function () {
          var $element = $(this);
          var requirementId = $element.attr('id').replace('pp-checklists-req-', '');

          // Fetch specific config or fallback to default
          var config = (typeof ppChecklists !== 'undefined' && ppChecklists.requirements[requirementId])
            ? ppChecklists.requirements[requirementId]
            : (typeof ppChecklists !== 'undefined' && ppChecklists.requirements['image_alt_count'])
              ? ppChecklists.requirements['image_alt_count']
              : null;

          if (!config || !config.value) {
            return;
          }

          var min = parseInt(config.value[0]);
          var max = parseInt(config.value[1]);

          if (shouldUpdateRequirement) {
            // Validate every image alt length against the config range
            var isValid = altLengths.every(function (len) {
              return PP_Checklists.check_valid_quantity(len, min, max);
            });

            $element.trigger(PP_Checklists.EVENT_UPDATE_REQUIREMENT_STATE, isValid);
          }
        });

        if (shouldUpdateRequirement) {
          lastSignature = signature;
        }
      });
    }
  } else {
    /**
     * For the Classic Editor
     */
    var $content = $('#content');
    var editor;
    var lastSignature = '';

    function update() {
      if ($imageAltCountElements.length === 0) {
        return;
      }

      var text;
      if (typeof editor === 'undefined' || !editor || editor.isHidden()) {
        text = $content.val();
      } else {
        text = editor.getContent({ format: 'raw' });
      }

      var altLengths = PP_Checklists.get_image_alt_lengths(text);
      var signature = altLengths.join(',');
      if (signature === lastSignature) {
        return;
      }

      $imageAltCountElements.each(function () {
        var $element = $(this);
        var requirementId = $element.attr('id').replace('pp-checklists-req-', '');

        var config = (typeof ppChecklists !== 'undefined' && ppChecklists.requirements[requirementId])
          ? ppChecklists.requirements[requirementId]
          : (typeof ppChecklists !== 'undefined' && ppChecklists.requirements['image_alt_count'])
            ? ppChecklists.requirements['image_alt_count']
            : null;

        if (!config || !config.value) {
          return;
        }

        var min = parseInt(config.value[0]);
        var max = parseInt(config.value[1]);

        var isValid = altLengths.every(function (len) {
          return PP_Checklists.check_valid_quantity(len, min, max);
        });

        $element.trigger(PP_Checklists.EVENT_UPDATE_REQUIREMENT_STATE, isValid);
      });

      lastSignature = signature;
    }

    // TinyMCE hooks
    $(document).on(PP_Checklists.EVENT_TINYMCE_LOADED, function (event, tinymce) {
      editor = tinymce.editors['content'];
      if (typeof editor !== 'undefined') {
        editor.onInit.add(function () {
          if (editor.id !== 'content') {
            return;
          }
          editor.on('nodechange keyup', _.debounce(update, 500));
        });
      }
    });

    $content.on('input keyup change', _.debounce(update, 500));
    update();
  }



  /**
   *
   * @type {Object}
   * @deprecated
   */
  window.PP_Content_Checklist = PP_Checklists;
})(jQuery, window, document, new wp.utils.WordCounter());

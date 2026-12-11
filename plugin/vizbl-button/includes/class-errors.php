<?php
defined( 'ABSPATH' ) || exit;

/** Errors that map to the same HTTP answers as Cloud: {"error": "...", "message": "..."}. */
class Vizbl_Button_Error extends Exception {
	/** @var int */
	public $status;
	/** @var string */
	public $code_name;

	public function __construct( $code_name, $message, $status ) {
		parent::__construct( $message );
		$this->code_name = $code_name;
		$this->status    = $status;
	}

	public static function invalid( $message ) {
		return new self( 'invalid_request', $message, 400 );
	}

	public static function not_found( $message ) {
		return new self( 'not_found', $message, 404 );
	}

	public static function conflict( $message ) {
		return new self( 'conflict', $message, 409 );
	}
}
